package com.example.devicelink.data.db

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import java.io.File

class DatabaseHelper(context: Context) : SQLiteOpenHelper(context, DATABASE_NAME, null, DATABASE_VERSION) {

    companion object {
        private const val DATABASE_NAME = "devicelink.db"
        private const val DATABASE_VERSION = 1

        // Devices Table
        const val TABLE_DEVICES = "devices"
        const val COL_DEVICE_ID = "id"
        const val COL_DEVICE_NAME = "name"
        const val COL_DEVICE_TYPE = "type"
        const val COL_DEVICE_PUBLIC_KEY = "public_key"
        const val COL_DEVICE_IS_TRUSTED = "is_trusted"

        // Transfers Table
        const val TABLE_TRANSFERS = "transfers"
        const val COL_TRANSFER_ID = "id"
        const val COL_TRANSFER_DEVICE_ID = "device_id"
        const val COL_TRANSFER_DIRECTION = "direction"
        const val COL_TRANSFER_FILE_NAME = "file_name"
        const val COL_TRANSFER_FILE_PATH = "file_path"
        const val COL_TRANSFER_FILE_SIZE = "file_size"
        const val COL_TRANSFER_CHECKSUM = "checksum"
        const val COL_TRANSFER_STATUS = "status"
        const val COL_TRANSFER_PROGRESS = "progress"
        const val COL_TRANSFER_BYTES_TRANSFERRED = "bytes_transferred"
        const val COL_TRANSFER_CREATED_AT = "created_at"
    }

    override fun onCreate(db: SQLiteDatabase) {
        val createDevicesTable = """
            CREATE TABLE $TABLE_DEVICES (
                $COL_DEVICE_ID TEXT PRIMARY KEY,
                $COL_DEVICE_NAME TEXT NOT NULL,
                $COL_DEVICE_TYPE TEXT NOT NULL,
                $COL_DEVICE_PUBLIC_KEY TEXT NOT NULL,
                $COL_DEVICE_IS_TRUSTED INTEGER DEFAULT 0
            )
        """.trimIndent()

        val createTransfersTable = """
            CREATE TABLE $TABLE_TRANSFERS (
                $COL_TRANSFER_ID TEXT PRIMARY KEY,
                $COL_TRANSFER_DEVICE_ID TEXT,
                $COL_TRANSFER_DIRECTION TEXT NOT NULL,
                $COL_TRANSFER_FILE_NAME TEXT NOT NULL,
                $COL_TRANSFER_FILE_PATH TEXT NOT NULL,
                $COL_TRANSFER_FILE_SIZE INTEGER NOT NULL,
                $COL_TRANSFER_CHECKSUM TEXT,
                $COL_TRANSFER_STATUS TEXT NOT NULL,
                $COL_TRANSFER_PROGRESS REAL DEFAULT 0.0,
                $COL_TRANSFER_BYTES_TRANSFERRED INTEGER DEFAULT 0,
                $COL_TRANSFER_CREATED_AT INTEGER NOT NULL,
                FOREIGN KEY($COL_TRANSFER_DEVICE_ID) REFERENCES $TABLE_DEVICES($COL_DEVICE_ID) ON DELETE SET NULL
            )
        """.trimIndent()

        db.execSQL(createDevicesTable)
        db.execSQL(createTransfersTable)
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        // Apply forward migrations one version at a time. Nothing to migrate yet
        // (still schema v1); a destructive drop-all here would throw away the
        // paired-device and transfer history on every future schema bump.
        for (v in (oldVersion + 1)..newVersion) {
            when (v) {
                // 2 -> db.execSQL("ALTER TABLE ...")
                else -> {}
            }
        }
    }

    // --- Devices Helper Methods ---
    fun insertDevice(id: String, name: String, type: String, publicKey: String, isTrusted: Boolean = false): Boolean {
        val db = this.writableDatabase
        val values = ContentValues().apply {
            put(COL_DEVICE_ID, id)
            put(COL_DEVICE_NAME, name)
            put(COL_DEVICE_TYPE, type)
            put(COL_DEVICE_PUBLIC_KEY, publicKey)
            put(COL_DEVICE_IS_TRUSTED, if (isTrusted) 1 else 0)
        }
        val result = db.insertWithOnConflict(TABLE_DEVICES, null, values, SQLiteDatabase.CONFLICT_REPLACE)
        return result != -1L
    }

    fun isDeviceTrusted(id: String): Boolean {
        val db = this.readableDatabase
        val cursor = db.query(
            TABLE_DEVICES, arrayOf(COL_DEVICE_IS_TRUSTED),
            "$COL_DEVICE_ID = ?", arrayOf(id),
            null, null, null
        )
        var trusted = false
        if (cursor.moveToFirst()) {
            trusted = cursor.getInt(cursor.getColumnIndexOrThrow(COL_DEVICE_IS_TRUSTED)) == 1
        }
        cursor.close()
        return trusted
    }

    fun getAllDevices(): List<Map<String, String>> {
        val list = mutableListOf<Map<String, String>>()
        val db = this.readableDatabase
        val cursor = db.rawQuery("SELECT * FROM $TABLE_DEVICES", null)
        if (cursor.moveToFirst()) {
            do {
                val map = mapOf(
                    "id" to cursor.getString(cursor.getColumnIndexOrThrow(COL_DEVICE_ID)),
                    "name" to cursor.getString(cursor.getColumnIndexOrThrow(COL_DEVICE_NAME)),
                    "type" to cursor.getString(cursor.getColumnIndexOrThrow(COL_DEVICE_TYPE)),
                    "public_key" to cursor.getString(cursor.getColumnIndexOrThrow(COL_DEVICE_PUBLIC_KEY))
                )
                list.add(map)
            } while (cursor.moveToNext())
        }
        cursor.close()
        return list
    }

    fun removeDevice(id: String) {
        val db = this.writableDatabase
        db.delete(TABLE_DEVICES, "$COL_DEVICE_ID = ?", arrayOf(id))
    }

    // --- Transfers Helper Methods ---
    fun insertOrUpdateTransfer(
        id: String, deviceId: String?, direction: String, fileName: String,
        filePath: String, fileSize: Long, checksum: String?, status: String,
        progress: Double, bytesTransferred: Long
    ) {
        val db = this.writableDatabase
        val values = ContentValues().apply {
            put(COL_TRANSFER_ID, id)
            put(COL_TRANSFER_DEVICE_ID, deviceId)
            put(COL_TRANSFER_DIRECTION, direction)
            put(COL_TRANSFER_FILE_NAME, fileName)
            put(COL_TRANSFER_FILE_PATH, filePath)
            put(COL_TRANSFER_FILE_SIZE, fileSize)
            put(COL_TRANSFER_CHECKSUM, checksum)
            put(COL_TRANSFER_STATUS, status)
            put(COL_TRANSFER_PROGRESS, progress)
            put(COL_TRANSFER_BYTES_TRANSFERRED, bytesTransferred)
            put(COL_TRANSFER_CREATED_AT, System.currentTimeMillis())
        }
        db.insertWithOnConflict(TABLE_TRANSFERS, null, values, SQLiteDatabase.CONFLICT_REPLACE)
    }

    /** Delete every transfer record. Backs the "حذف السجل" action. */
    fun clearTransfers() {
        writableDatabase.delete(TABLE_TRANSFERS, null, null)
    }

    fun getTransferHistory(): List<Map<String, Any>> {
        val list = mutableListOf<Map<String, Any>>()
        val db = this.readableDatabase
        val cursor = db.rawQuery("SELECT * FROM $TABLE_TRANSFERS ORDER BY $COL_TRANSFER_CREATED_AT DESC", null)
        if (cursor.moveToFirst()) {
            do {
                val map = mapOf(
                    "id" to cursor.getString(cursor.getColumnIndexOrThrow(COL_TRANSFER_ID)),
                    "device_id" to (cursor.getString(cursor.getColumnIndexOrThrow(COL_TRANSFER_DEVICE_ID)) ?: ""),
                    "direction" to cursor.getString(cursor.getColumnIndexOrThrow(COL_TRANSFER_DIRECTION)),
                    "file_name" to cursor.getString(cursor.getColumnIndexOrThrow(COL_TRANSFER_FILE_NAME)),
                    "file_path" to cursor.getString(cursor.getColumnIndexOrThrow(COL_TRANSFER_FILE_PATH)),
                    "file_size" to cursor.getLong(cursor.getColumnIndexOrThrow(COL_TRANSFER_FILE_SIZE)),
                    "status" to cursor.getString(cursor.getColumnIndexOrThrow(COL_TRANSFER_STATUS)),
                    "progress" to cursor.getDouble(cursor.getColumnIndexOrThrow(COL_TRANSFER_PROGRESS)),
                    "bytes_transferred" to cursor.getLong(cursor.getColumnIndexOrThrow(COL_TRANSFER_BYTES_TRANSFERRED)),
                    "created_at" to cursor.getLong(cursor.getColumnIndexOrThrow(COL_TRANSFER_CREATED_AT))
                )
                list.add(map)
            } while (cursor.moveToNext())
        }
        cursor.close()
        return list
    }
}
