package com.homelab.app.core

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.HeartRateVariabilityRmssdRecord
import androidx.health.connect.client.records.OxygenSaturationRecord
import androidx.health.connect.client.records.RespiratoryRateRecord
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.TotalCaloriesBurnedRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import org.json.JSONArray
import org.json.JSONObject
import java.time.Duration
import java.time.Instant
import java.time.temporal.ChronoUnit

enum class HealthConnectAvailability {
    AVAILABLE,
    UPDATE_REQUIRED,
    UNAVAILABLE
}

object HealthConnectManager {

    const val PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND =
        "android.permission.health.READ_HEALTH_DATA_IN_BACKGROUND"

    val REQUIRED_PERMISSIONS: Set<String> = setOf(
        HealthPermission.getReadPermission(StepsRecord::class),
        HealthPermission.getReadPermission(HeartRateRecord::class),
        HealthPermission.getReadPermission(RestingHeartRateRecord::class),
        HealthPermission.getReadPermission(HeartRateVariabilityRmssdRecord::class),
        HealthPermission.getReadPermission(OxygenSaturationRecord::class),
        HealthPermission.getReadPermission(SleepSessionRecord::class),
        HealthPermission.getReadPermission(DistanceRecord::class),
        HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class),
        HealthPermission.getReadPermission(TotalCaloriesBurnedRecord::class),
        HealthPermission.getReadPermission(ExerciseSessionRecord::class),
        HealthPermission.getReadPermission(WeightRecord::class),
        HealthPermission.getReadPermission(RespiratoryRateRecord::class)
    )

    val ALL_PERMISSIONS_WITH_BACKGROUND: Set<String> =
        REQUIRED_PERMISSIONS + PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND

    fun getAvailability(context: Context): HealthConnectAvailability {
        return when (HealthConnectClient.getSdkStatus(context)) {
            HealthConnectClient.SDK_AVAILABLE -> HealthConnectAvailability.AVAILABLE
            HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> HealthConnectAvailability.UPDATE_REQUIRED
            else -> HealthConnectAvailability.UNAVAILABLE
        }
    }

    suspend fun getGrantedPermissions(context: Context): Set<String> {
        if (getAvailability(context) != HealthConnectAvailability.AVAILABLE) return emptySet()
        return runCatching {
            val client = HealthConnectClient.getOrCreate(context)
            client.permissionController.getGrantedPermissions()
        }.getOrDefault(emptySet())
    }

    suspend fun hasAnyReadPermission(context: Context): Boolean {
        val granted = getGrantedPermissions(context)
        return REQUIRED_PERMISSIONS.any { it in granted }
    }

    fun openInstallOrSettings(context: Context) {
        val intent = runCatching {
            context.packageManager.getLaunchIntentForPackage("com.google.android.apps.healthdata")
        }.getOrNull() ?: Intent(Intent.ACTION_VIEW).apply {
            data = Uri.parse("market://details?id=com.google.android.apps.healthdata")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        runCatching {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
        }
    }

    suspend fun collectRecentSamples(context: Context, daysBack: Long = 7): JSONArray {
        val out = JSONArray()
        if (getAvailability(context) != HealthConnectAvailability.AVAILABLE) return out

        val client = runCatching { HealthConnectClient.getOrCreate(context) }.getOrNull() ?: return out
        val granted = runCatching { client.permissionController.getGrantedPermissions() }.getOrDefault(emptySet())
        if (granted.isEmpty()) return out

        val now = Instant.now()
        val start = now.minus(daysBack.coerceIn(1, 30), ChronoUnit.DAYS)
        val range = TimeRangeFilter.between(start, now)

        fun addSample(
            uid: String,
            ts: Long,
            endTs: Long? = null,
            metric: String,
            value: Double? = null,
            valueText: String = "",
            unit: String = "",
            sourceApp: String = "",
            sourceDevice: String = "",
            metadata: JSONObject? = null
        ) {
            out.put(JSONObject().apply {
                put("recordUid", uid)
                put("ts", ts)
                if (endTs != null) put("endTs", endTs)
                put("metric", metric)
                if (value != null) put("value", value)
                if (valueText.isNotBlank()) put("valueText", valueText)
                put("unit", unit)
                put("sourceApp", sourceApp)
                put("sourceDevice", sourceDevice)
                if (metadata != null) put("metadata", metadata)
            })
        }

        // 1. Steps
        if (HealthPermission.getReadPermission(StepsRecord::class) in granted) {
            runCatching {
                val resp = client.readRecords(ReadRecordsRequest(StepsRecord::class, timeRangeFilter = range))
                for (r in resp.records) {
                    val srcApp = r.metadata.dataOrigin.packageName
                    val srcDev = r.metadata.device?.model.orEmpty()
                    addSample(
                        uid = "steps:${r.metadata.id}",
                        ts = r.startTime.toEpochMilli(),
                        endTs = r.endTime.toEpochMilli(),
                        metric = "steps",
                        value = r.count.toDouble(),
                        unit = "steps",
                        sourceApp = srcApp,
                        sourceDevice = srcDev
                    )
                }
            }
        }

        // 2. Heart Rate (cap to reasonable density per sync)
        if (HealthPermission.getReadPermission(HeartRateRecord::class) in granted) {
            runCatching {
                val resp = client.readRecords(ReadRecordsRequest(HeartRateRecord::class, timeRangeFilter = range))
                var count = 0
                for (r in resp.records) {
                    val srcApp = r.metadata.dataOrigin.packageName
                    val srcDev = r.metadata.device?.model.orEmpty()
                    val step = if (r.samples.size > 60) (r.samples.size / 60).coerceAtLeast(1) else 1
                    r.samples.forEachIndexed { idx, s ->
                        if (idx % step == 0 && count < 1200) {
                            count++
                            addSample(
                                uid = "hr:${r.metadata.id}:${s.time.toEpochMilli()}",
                                ts = s.time.toEpochMilli(),
                                metric = "heart_rate",
                                value = s.beatsPerMinute.toDouble(),
                                unit = "bpm",
                                sourceApp = srcApp,
                                sourceDevice = srcDev
                            )
                        }
                    }
                }
            }
        }

        // 3. Resting Heart Rate
        if (HealthPermission.getReadPermission(RestingHeartRateRecord::class) in granted) {
            runCatching {
                val resp = client.readRecords(ReadRecordsRequest(RestingHeartRateRecord::class, timeRangeFilter = range))
                for (r in resp.records) {
                    addSample(
                        uid = "rhr:${r.metadata.id}",
                        ts = r.time.toEpochMilli(),
                        metric = "resting_heart_rate",
                        value = r.beatsPerMinute.toDouble(),
                        unit = "bpm",
                        sourceApp = r.metadata.dataOrigin.packageName,
                        sourceDevice = r.metadata.device?.model.orEmpty()
                    )
                }
            }
        }

        // 4. HRV RMSSD (Ring & Watch ready)
        if (HealthPermission.getReadPermission(HeartRateVariabilityRmssdRecord::class) in granted) {
            runCatching {
                val resp = client.readRecords(ReadRecordsRequest(HeartRateVariabilityRmssdRecord::class, timeRangeFilter = range))
                for (r in resp.records) {
                    addSample(
                        uid = "hrv:${r.metadata.id}",
                        ts = r.time.toEpochMilli(),
                        metric = "hrv_rmssd",
                        value = r.heartRateVariabilityMillis,
                        unit = "ms",
                        sourceApp = r.metadata.dataOrigin.packageName,
                        sourceDevice = r.metadata.device?.model.orEmpty()
                    )
                }
            }
        }

        // 5. SpO2
        if (HealthPermission.getReadPermission(OxygenSaturationRecord::class) in granted) {
            runCatching {
                val resp = client.readRecords(ReadRecordsRequest(OxygenSaturationRecord::class, timeRangeFilter = range))
                for (r in resp.records) {
                    addSample(
                        uid = "spo2:${r.metadata.id}",
                        ts = r.time.toEpochMilli(),
                        metric = "spo2",
                        value = r.percentage.value,
                        unit = "%",
                        sourceApp = r.metadata.dataOrigin.packageName,
                        sourceDevice = r.metadata.device?.model.orEmpty()
                    )
                }
            }
        }

        // 6. Sleep Sessions with Stages (Deep / REM / Light / Awake)
        if (HealthPermission.getReadPermission(SleepSessionRecord::class) in granted) {
            runCatching {
                val resp = client.readRecords(ReadRecordsRequest(SleepSessionRecord::class, timeRangeFilter = range))
                for (r in resp.records) {
                    val totalMin = Duration.between(r.startTime, r.endTime).toMinutes().coerceAtLeast(0)
                    var deepMin = 0L
                    var remMin = 0L
                    var lightMin = 0L
                    var awakeMin = 0L
                    for (st in r.stages) {
                        val m = Duration.between(st.startTime, st.endTime).toMinutes().coerceAtLeast(0)
                        when (st.stage) {
                            SleepSessionRecord.STAGE_TYPE_DEEP -> deepMin += m
                            SleepSessionRecord.STAGE_TYPE_REM -> remMin += m
                            SleepSessionRecord.STAGE_TYPE_LIGHT,
                            SleepSessionRecord.STAGE_TYPE_SLEEPING -> lightMin += m
                            SleepSessionRecord.STAGE_TYPE_AWAKE,
                            SleepSessionRecord.STAGE_TYPE_AWAKE_IN_BED -> awakeMin += m
                        }
                    }
                    val meta = JSONObject().apply {
                        put("title", r.title.orEmpty())
                        put("stages", JSONObject().apply {
                            put("deep_min", deepMin)
                            put("rem_min", remMin)
                            put("light_min", lightMin)
                            put("awake_min", awakeMin)
                        })
                    }
                    addSample(
                        uid = "sleep:${r.metadata.id}",
                        ts = r.startTime.toEpochMilli(),
                        endTs = r.endTime.toEpochMilli(),
                        metric = "sleep_session",
                        value = totalMin.toDouble(),
                        unit = "min",
                        sourceApp = r.metadata.dataOrigin.packageName,
                        sourceDevice = r.metadata.device?.model.orEmpty(),
                        metadata = meta
                    )
                }
            }
        }

        // 7. Distance
        if (HealthPermission.getReadPermission(DistanceRecord::class) in granted) {
            runCatching {
                val resp = client.readRecords(ReadRecordsRequest(DistanceRecord::class, timeRangeFilter = range))
                for (r in resp.records) {
                    addSample(
                        uid = "dist:${r.metadata.id}",
                        ts = r.startTime.toEpochMilli(),
                        endTs = r.endTime.toEpochMilli(),
                        metric = "distance_m",
                        value = r.distance.inMeters,
                        unit = "m",
                        sourceApp = r.metadata.dataOrigin.packageName,
                        sourceDevice = r.metadata.device?.model.orEmpty()
                    )
                }
            }
        }

        // 8. Active & Total Calories
        if (HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class) in granted) {
            runCatching {
                val resp = client.readRecords(ReadRecordsRequest(ActiveCaloriesBurnedRecord::class, timeRangeFilter = range))
                for (r in resp.records) {
                    addSample(
                        uid = "acal:${r.metadata.id}",
                        ts = r.startTime.toEpochMilli(),
                        endTs = r.endTime.toEpochMilli(),
                        metric = "active_calories",
                        value = r.energy.inKilocalories,
                        unit = "kcal",
                        sourceApp = r.metadata.dataOrigin.packageName,
                        sourceDevice = r.metadata.device?.model.orEmpty()
                    )
                }
            }
        }
        if (HealthPermission.getReadPermission(TotalCaloriesBurnedRecord::class) in granted) {
            runCatching {
                val resp = client.readRecords(ReadRecordsRequest(TotalCaloriesBurnedRecord::class, timeRangeFilter = range))
                for (r in resp.records) {
                    addSample(
                        uid = "tcal:${r.metadata.id}",
                        ts = r.startTime.toEpochMilli(),
                        endTs = r.endTime.toEpochMilli(),
                        metric = "total_calories",
                        value = r.energy.inKilocalories,
                        unit = "kcal",
                        sourceApp = r.metadata.dataOrigin.packageName,
                        sourceDevice = r.metadata.device?.model.orEmpty()
                    )
                }
            }
        }

        // 9. Workouts / Exercise Sessions
        if (HealthPermission.getReadPermission(ExerciseSessionRecord::class) in granted) {
            runCatching {
                val resp = client.readRecords(ReadRecordsRequest(ExerciseSessionRecord::class, timeRangeFilter = range))
                for (r in resp.records) {
                    val mins = Duration.between(r.startTime, r.endTime).toMinutes().coerceAtLeast(1)
                    addSample(
                        uid = "ex:${r.metadata.id}",
                        ts = r.startTime.toEpochMilli(),
                        endTs = r.endTime.toEpochMilli(),
                        metric = "exercise_session",
                        value = mins.toDouble(),
                        valueText = r.title.orEmpty().ifBlank { "Exercise #${r.exerciseType}" },
                        unit = "min",
                        sourceApp = r.metadata.dataOrigin.packageName,
                        sourceDevice = r.metadata.device?.model.orEmpty(),
                        metadata = JSONObject().put("exerciseType", r.exerciseType)
                    )
                }
            }
        }

        // 10. Body Weight & Respiratory Rate
        if (HealthPermission.getReadPermission(WeightRecord::class) in granted) {
            runCatching {
                val resp = client.readRecords(ReadRecordsRequest(WeightRecord::class, timeRangeFilter = range))
                for (r in resp.records) {
                    addSample(
                        uid = "weight:${r.metadata.id}",
                        ts = r.time.toEpochMilli(),
                        metric = "body_weight_kg",
                        value = r.weight.inKilograms,
                        unit = "kg",
                        sourceApp = r.metadata.dataOrigin.packageName,
                        sourceDevice = r.metadata.device?.model.orEmpty()
                    )
                }
            }
        }
        if (HealthPermission.getReadPermission(RespiratoryRateRecord::class) in granted) {
            runCatching {
                val resp = client.readRecords(ReadRecordsRequest(RespiratoryRateRecord::class, timeRangeFilter = range))
                for (r in resp.records) {
                    addSample(
                        uid = "resp:${r.metadata.id}",
                        ts = r.time.toEpochMilli(),
                        metric = "respiratory_rate",
                        value = r.rate,
                        unit = "rpm",
                        sourceApp = r.metadata.dataOrigin.packageName,
                        sourceDevice = r.metadata.device?.model.orEmpty()
                    )
                }
            }
        }

        return out
    }
}
