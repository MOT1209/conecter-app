# بروتوكول الاتصال والمراسلة لـ DeviceLink (Communication Protocol Specification)

يصف هذا الملف هيكل وصيغة الرسائل المتبادلة بين تطبيق الهاتف (أندرويد) وتطبيق سطح المكتب (ويندوز) عبر قناتي الاتصال (WebSocket للتحكم و Raw TCP لنقل الملفات).

---

## 1. قناة التحكم (WebSocket Control Channel)
تُستخدم لتبادل رسائل الإشارات والتحكم بصيغة JSON. جميع الرسائل يجب أن تتبع الهيكل العام التالي:

```json
{
  "type": "MESSAGE_TYPE",
  "timestamp": 1724074800000,
  "payload": {}
}
```

### أ. طلب نقل الملف (TRANSFER_REQUEST)
يرسلها الطرف المرسل (Sender) لطلب إذن بإرسال ملف أو أكثر.

```json
{
  "type": "TRANSFER_REQUEST",
  "timestamp": 1724074800000,
  "payload": {
    "transfer_id": "transfer_uuid_12345",
    "sender_device_id": "phone_uuid_9981",
    "total_files": 1,
    "total_size_bytes": 104857600,
    "files": [
      {
        "file_id": "file_uuid_abcde",
        "file_name": "vacation_video.mp4",
        "file_size": 104857600,
        "checksum_sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
        "is_directory": false
      }
    ]
  }
}
```

### ب. رد طلب النقل (TRANSFER_RESPONSE)
يرسلها المستقبل للموافقة على البدء أو الرفض أو التحديد للاستئناف.

```json
{
  "type": "TRANSFER_RESPONSE",
  "timestamp": 1724074805000,
  "payload": {
    "transfer_id": "transfer_uuid_12345",
    "accepted": true,
    "reason": "approved", // or "user_rejected", "insufficient_storage"
    "files_resume_info": [
      {
        "file_id": "file_uuid_abcde",
        "bytes_received": 0 // إذا كان الملف جديداً، أو قيمة البايتات السابقة للاستئناف
      }
    ]
  }
}
```

### ج. أوامر التحكم بالتدفق (TRANSFER_CONTROL)
لإيقاف، استكمال، أو إلغاء النقل الجاري.

```json
{
  "type": "TRANSFER_CONTROL",
  "timestamp": 1724074810000,
  "payload": {
    "transfer_id": "transfer_uuid_12345",
    "action": "PAUSE" // "PAUSE" | "RESUME" | "CANCEL"
  }
}
```

---

## 2. قناة البيانات (Raw TCP Data Channel)
بعد موافقة المستقبل عبر WebSocket، يفتح المرسل مقبس TCP مخصص لنقل الملف. يتم نقل البيانات في أجزاء (Chunks) مغلفة ببنية ثنائية (Binary Frame) لضمان الأمان والتحقق من سلامة الأجزاء:

### بنية جزء النقل الثنائي (Binary Chunk Frame Structure)
تتكون كل حزمة مرسلة عبر مقبس الـ TCP من ترويسة (Header) ثابتة الطول تليها البيانات والتحقق:

```text
┌──────────────────────────┬──────────────────────────┬──────────────────────────┬──────────────────────────┐
│  Chunk Index (4 Bytes)   │   Data Length (4 Bytes)  │   Binary Data (N Bytes)  │  Chunk SHA-256 (32 Bytes)│
└──────────────────────────┴──────────────────────────┴──────────────────────────┴──────────────────────────┘
```

* **Chunk Index:** رقم تسلسلي يبدأ من `0` للجزء الأول للملف، ويستخدم للتأكد من وصول الأجزاء بالترتيب ولدعم ميزة الاستئناف.
* **Data Length:** طول مصفوفة البايتات الفعلية للجزء (القيمة الافتراضية للجزء هي `1048576` بايت أي 1 MB).
* **Binary Data:** محتوى الملف الفعلي لهذا الجزء.
* **Chunk SHA-256:** كود التحقق من سلامة هذا الجزء تحديداً للتأكد من عدم وجود أخطاء في الذاكرة أثناء النقل.
