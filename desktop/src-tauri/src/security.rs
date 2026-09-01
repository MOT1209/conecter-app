//! Security layer: self-signed TLS identity + Ed25519 device authentication.
//!
//! The desktop generates a long-lived self-signed certificate on first run and
//! persists it under the app data directory. The SHA-256 fingerprint of that
//! certificate is embedded in the pairing QR code, so Android can pin it
//! (trust-on-first-use with an out-of-band fingerprint = no CA needed).

use std::fs;
use std::io::BufReader;
use std::path::PathBuf;
use std::sync::Arc;

use ring::rand::SystemRandom;
use ring::signature::{self, Ed25519KeyPair, KeyPair, UnparsedPublicKey};
use rustls::pki_types::{CertificateDer, PrivateKeyDer};
use rustls::ServerConfig;

use crate::error::{AppError, AppResult};

// ─── Paths ────────────────────────────────────────────────────────────────────

fn security_dir() -> AppResult<PathBuf> {
    let mut dir = dirs::data_local_dir()
        .ok_or_else(|| AppError::Security("no local data directory available".into()))?;
    dir.push("DeviceLink");
    dir.push("security");
    fs::create_dir_all(&dir)?;
    Ok(dir)
}

fn cert_path() -> AppResult<PathBuf> { Ok(security_dir()?.join("device.crt.pem")) }
fn key_path() -> AppResult<PathBuf> { Ok(security_dir()?.join("device.key.pem")) }
fn ed25519_path() -> AppResult<PathBuf> { Ok(security_dir()?.join("identity.pk8")) }

// ─── TLS identity ─────────────────────────────────────────────────────────────

pub struct TlsIdentity {
    pub cert_pem: String,
    pub key_pem: String,
    /// Lowercase hex SHA-256 of the DER certificate — shared via QR for pinning.
    pub fingerprint: String,
}

/// Load the persisted TLS identity, generating one on first run.
pub fn load_or_create_tls_identity() -> AppResult<TlsIdentity> {
    let cert_file = cert_path()?;
    let key_file = key_path()?;

    if cert_file.exists() && key_file.exists() {
        let cert_pem = fs::read_to_string(&cert_file)?;
        let key_pem = fs::read_to_string(&key_file)?;
        let fingerprint = fingerprint_of_pem(&cert_pem)?;
        return Ok(TlsIdentity { cert_pem, key_pem, fingerprint });
    }

    // Subject alt names cover loopback plus the current LAN address so Android
    // can validate the hostname it actually dialled.
    let mut sans = vec!["localhost".to_string(), "127.0.0.1".to_string()];
    let lan_ip = crate::network::get_local_ip();
    if !sans.contains(&lan_ip) {
        sans.push(lan_ip);
    }

    let cert = rcgen::generate_simple_self_signed(sans)
        .map_err(|e| AppError::Security(format!("certificate generation failed: {e}")))?;

    let cert_pem = cert
        .serialize_pem()
        .map_err(|e| AppError::Security(format!("certificate serialization failed: {e}")))?;
    let key_pem = cert.serialize_private_key_pem();

    fs::write(&cert_file, &cert_pem)?;
    fs::write(&key_file, &key_pem)?;
    restrict_permissions(&key_file);

    let fingerprint = fingerprint_of_pem(&cert_pem)?;
    println!("[TLS] Generated new identity, fingerprint {}", fingerprint);
    Ok(TlsIdentity { cert_pem, key_pem, fingerprint })
}

/// Build a rustls server config from the persisted identity.
pub fn build_server_config(identity: &TlsIdentity) -> AppResult<Arc<ServerConfig>> {
    let certs = parse_certs(&identity.cert_pem)?;
    let key = parse_key(&identity.key_pem)?;

    let config = ServerConfig::builder()
        .with_no_client_auth()
        .with_single_cert(certs, key)
        .map_err(|e| AppError::Security(format!("invalid TLS material: {e}")))?;

    Ok(Arc::new(config))
}

fn parse_certs(pem: &str) -> AppResult<Vec<CertificateDer<'static>>> {
    let mut reader = BufReader::new(pem.as_bytes());
    let certs: Result<Vec<_>, _> = rustls_pemfile::certs(&mut reader).collect();
    let certs = certs.map_err(|e| AppError::Security(format!("cannot parse certificate: {e}")))?;
    if certs.is_empty() {
        return Err(AppError::Security("certificate file contains no certificate".into()));
    }
    Ok(certs)
}

fn parse_key(pem: &str) -> AppResult<PrivateKeyDer<'static>> {
    let mut reader = BufReader::new(pem.as_bytes());
    rustls_pemfile::private_key(&mut reader)
        .map_err(|e| AppError::Security(format!("cannot parse private key: {e}")))?
        .ok_or_else(|| AppError::Security("key file contains no private key".into()))
}

fn fingerprint_of_pem(pem: &str) -> AppResult<String> {
    let certs = parse_certs(pem)?;
    let digest = ring::digest::digest(&ring::digest::SHA256, certs[0].as_ref());
    Ok(hex::encode(digest.as_ref()))
}

// ─── Ed25519 device identity ──────────────────────────────────────────────────

/// Load (or create) this device's Ed25519 signing key.
fn load_or_create_keypair() -> AppResult<Ed25519KeyPair> {
    let path = ed25519_path()?;

    if path.exists() {
        let pkcs8 = fs::read(&path)?;
        return Ed25519KeyPair::from_pkcs8(&pkcs8)
            .map_err(|_| AppError::Security("stored identity key is corrupt".into()));
    }

    let rng = SystemRandom::new();
    let pkcs8 = Ed25519KeyPair::generate_pkcs8(&rng)
        .map_err(|_| AppError::Security("cannot generate identity key".into()))?;
    fs::write(&path, pkcs8.as_ref())?;
    restrict_permissions(&path);

    Ed25519KeyPair::from_pkcs8(pkcs8.as_ref())
        .map_err(|_| AppError::Security("generated identity key is unusable".into()))
}

/// This desktop's Ed25519 public key, lowercase hex.
pub fn public_key_hex() -> AppResult<String> {
    let kp = load_or_create_keypair()?;
    Ok(hex::encode(kp.public_key().as_ref()))
}

/// Sign a challenge with this device's key. Returns lowercase hex.
pub fn sign(message: &[u8]) -> AppResult<String> {
    let kp = load_or_create_keypair()?;
    Ok(hex::encode(kp.sign(message).as_ref()))
}

/// Verify a peer's Ed25519 signature over `message`.
///
/// `public_key_hex` and `signature_hex` are lowercase hex as sent on the wire.
pub fn verify(public_key_hex: &str, message: &[u8], signature_hex: &str) -> bool {
    let (Ok(pk), Ok(sig)) = (hex::decode(public_key_hex), hex::decode(signature_hex)) else {
        return false;
    };
    if pk.len() != 32 || sig.len() != 64 {
        return false;
    }
    UnparsedPublicKey::new(&signature::ED25519, pk)
        .verify(message, &sig)
        .is_ok()
}

/// Cryptographically random nonce used as an authentication challenge.
pub fn random_challenge() -> AppResult<String> {
    use ring::rand::SecureRandom;
    let mut buf = [0u8; 32];
    SystemRandom::new()
        .fill(&mut buf)
        .map_err(|_| AppError::Security("system RNG unavailable".into()))?;
    Ok(hex::encode(buf))
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

#[cfg(unix)]
fn restrict_permissions(path: &std::path::Path) {
    use std::os::unix::fs::PermissionsExt;
    let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
}

#[cfg(not(unix))]
fn restrict_permissions(_path: &std::path::Path) {
    // On Windows the per-user AppData\Local ACL already restricts access.
}

// ─── Outbound pinning (desktop → phone) ───────────────────────────────────────

/// Verifier that accepts exactly one certificate: the one whose SHA-256 matches
/// the fingerprint the phone reported over the authenticated control channel.
/// No CA is involved, so this pin is the entire basis of trust.
#[derive(Debug)]
struct PinnedVerifier {
    expected: Vec<u8>,
}

impl rustls::client::danger::ServerCertVerifier for PinnedVerifier {
    fn verify_server_cert(
        &self,
        end_entity: &CertificateDer<'_>,
        _intermediates: &[CertificateDer<'_>],
        _server_name: &rustls::pki_types::ServerName<'_>,
        _ocsp: &[u8],
        _now: rustls::pki_types::UnixTime,
    ) -> Result<rustls::client::danger::ServerCertVerified, rustls::Error> {
        let actual = ring::digest::digest(&ring::digest::SHA256, end_entity.as_ref());

        // Constant-time compare so a mismatch leaks nothing about the digest.
        if !constant_time_eq(actual.as_ref(), &self.expected) {
            return Err(rustls::Error::General(
                "بصمة شهادة الجهاز غير مطابقة".into(),
            ));
        }
        Ok(rustls::client::danger::ServerCertVerified::assertion())
    }

    fn verify_tls12_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &rustls::DigitallySignedStruct,
    ) -> Result<rustls::client::danger::HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls12_signature(
            message,
            cert,
            dss,
            &rustls::crypto::ring::default_provider().signature_verification_algorithms,
        )
    }

    fn verify_tls13_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &rustls::DigitallySignedStruct,
    ) -> Result<rustls::client::danger::HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls13_signature(
            message,
            cert,
            dss,
            &rustls::crypto::ring::default_provider().signature_verification_algorithms,
        )
    }

    fn supported_verify_schemes(&self) -> Vec<rustls::SignatureScheme> {
        rustls::crypto::ring::default_provider()
            .signature_verification_algorithms
            .supported_schemes()
    }
}

/// Compare two digests without an early exit that would reveal where they differ.
fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// TLS connector pinned to `fingerprint` (lowercase hex SHA-256 of the cert).
pub fn pinned_connector(fingerprint: &str) -> AppResult<tokio_rustls::TlsConnector> {
    let expected = hex::decode(fingerprint)
        .map_err(|_| AppError::Security("بصمة الشهادة ليست بصيغة hex صالحة".into()))?;
    if expected.len() != 32 {
        return Err(AppError::Security("طول بصمة الشهادة غير صحيح".into()));
    }

    let config = rustls::ClientConfig::builder()
        .dangerous()
        .with_custom_certificate_verifier(Arc::new(PinnedVerifier { expected }))
        .with_no_client_auth();

    Ok(tokio_rustls::TlsConnector::from(Arc::new(config)))
}
