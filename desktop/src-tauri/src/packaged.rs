//! What differs when Wasl runs from an MSIX package (Microsoft Store): Windows
//! updates it, and starting with Windows goes through a declared startup task,
//! because a package's writes to the registry's Run key are not seen by Windows.
//!
//! Decided at run time, so the Store and the installers ship the same program.

/// Must match `TaskId` in `msix/AppxManifest.xml`.
#[cfg(windows)]
const STARTUP_TASK: &str = "WaslStartup";

#[cfg(windows)]
pub fn is_packaged() -> bool {
    windows::ApplicationModel::Package::Current().is_ok()
}

#[cfg(not(windows))]
pub fn is_packaged() -> bool {
    false
}

#[cfg(windows)]
mod startup {
    use windows::ApplicationModel::{StartupTask, StartupTaskState};
    use windows::core::{Result, HSTRING};

    fn task() -> Result<StartupTask> {
        StartupTask::GetAsync(&HSTRING::from(super::STARTUP_TASK))?.get()
    }

    fn is_on(state: StartupTaskState) -> bool {
        matches!(state, StartupTaskState::Enabled | StartupTaskState::EnabledByPolicy)
    }

    pub fn is_enabled() -> Result<bool> {
        Ok(is_on(task()?.State()?))
    }

    /// Whether it is on afterwards: Windows refuses to turn it back on when the
    /// user turned it off in Task Manager or in Windows' settings.
    pub fn set(enabled: bool) -> Result<bool> {
        let task = task()?;
        if enabled {
            Ok(is_on(task.RequestEnableAsync()?.get()?))
        } else {
            task.Disable()?;
            Ok(is_on(task.State()?))
        }
    }
}

#[cfg(windows)]
pub fn startup_enabled() -> bool {
    startup::is_enabled().unwrap_or(false)
}

#[cfg(windows)]
pub fn set_startup(enabled: bool) -> Result<(), String> {
    match startup::set(enabled) {
        Ok(now) if now == enabled => Ok(()),
        Ok(_) => Err("غيّره من إعدادات ويندوز ← التطبيقات ← بدء التشغيل".into()),
        Err(e) => Err(e.to_string()),
    }
}

#[cfg(not(windows))]
pub fn startup_enabled() -> bool {
    false
}

#[cfg(not(windows))]
pub fn set_startup(_enabled: bool) -> Result<(), String> {
    Err("not packaged".into())
}
