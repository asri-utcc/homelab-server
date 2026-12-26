package com.homelab.app.core

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.aggregate.AggregateMetric
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.HeartRateVariabilityRmssdRecord
import androidx.health.connect.client.records.OxygenSaturationRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.RespiratoryRateRecord
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.TotalCaloriesBurnedRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import org.json.JSONArray
import org.json.JSONObject
import java.time.Duration
import java.time.Instant
import java.time.LocalDateTime
import java.time.Period
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import kotlin.reflect.KClass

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

    suspend fun hasBackgroundReadPermission(context: Context): Boolean {
        val granted = getGrantedPermissions(context)
        return PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND in granted
    }

    /**
     * Paginate through all Health Connect records in descending order (newest first!)
     * so today's / latest data is ALWAYS fetched even when a 7-day window exceeds 1,000 records.
     */
    private suspend fun <T : Record> readAllRecords(
        client: HealthConnectClient,
        recordType: KClass<T>,
        range: TimeRangeFilter,
        maxRecords: Int = 5000,
        maxPages: Int = 10
    ): List<T> {
        val all = mutableListOf<T>()
        var pageToken: String? = null
        var page = 0
        do {
            val resp = client.readRecords(
                ReadRecordsRequest(
                    recordType = recordType,
                    timeRangeFilter = range,
                    ascendingOrder = false,
                    pageSize = 1000,
                    pageToken = pageToken
                )
            )
            all.addAll(resp.records)
            pageToken = resp.pageToken
            page++
        } while (pageToken != null && all.size < maxRecords && page < maxPages)
        return all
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

        // 0. Official Health Connect Daily Aggregates (cross-source deduplicated by Android OS!)
        // Placed FIRST so chunked uploads deliver today's authoritative totals immediately.
        val aggMetrics = mutableSetOf<AggregateMetric<*>>()
        val canReadSteps = HealthPermission.getReadPermission(StepsRecord::class) in granted
        val canReadDist = HealthPermission.getReadPermission(DistanceRecord::class) in granted
        val canReadAcal = HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class) in granted
        val canReadTcal = HealthPermission.getReadPermission(TotalCaloriesBurnedRecord::class) in granted
        if (canReadSteps) aggMetrics.add(StepsRecord.COUNT_TOTAL)
        if (canReadDist) aggMetrics.add(DistanceRecord.DISTANCE_TOTAL)
        if (canReadAcal) aggMetrics.add(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL)
        if (canReadTcal) aggMetrics.add(TotalCaloriesBurnedRecord.ENERGY_TOTAL)

        if (aggMetrics.isNotEmpty()) {
            runCatching {
                val zone = ZoneId.systemDefault()
                val nowLocal = LocalDateTime.now(zone)
                val todayDate = nowLocal.toLocalDate()
                val todayKey = todayDate.format(DateTimeFormatter.ISO_LOCAL_DATE)
                val startLocal = todayDate.minusDays((daysBack.coerceIn(1, 30) - 1)).atStartOfDay()
                val endLocal = if (nowLocal.isAfter(startLocal)) nowLocal else startLocal.plusSeconds(1)
                val buckets = client.aggregateGroupByPeriod(
                    AggregateGroupByPeriodRequest(
                        metrics = aggMetrics,
                        timeRangeFilter = TimeRangeFilter.between(startLocal, endLocal),
                        timeRangeSlicer = Period.ofDays(1)
                    )
                )
                var sawTodaySteps = false
                for (b in buckets.reversed()) {
                    val dayKey = b.startTime.toLocalDate().format(DateTimeFormatter.ISO_LOCAL_DATE)
                    val bStartMs = b.startTime.atZone(zone).toInstant().toEpochMilli()
                    val bEndMs = b.endTime.atZone(zone).toInstant().toEpochMilli()
                    val origins = b.result.dataOrigins.map { it.packageName }.sorted()
                    val meta = JSONObject().apply {
                        put("date", dayKey)
                        put("dataOrigins", JSONArray(origins))
                        put("aggregated", true)
                    }
                    if (canReadSteps) {
                        val sCount = b.result[StepsRecord.COUNT_TOTAL]
                        if (sCount != null) {
                            if (dayKey == todayKey) sawTodaySteps = true
                            addSample(
                                uid = "steps_daily:$dayKey",
                                ts = bStartMs,
                                endTs = bEndMs,
                                metric = "steps_daily_agg",
                                value = sCount.toDouble(),
                                unit = "steps",
                                sourceApp = "health_connect_aggregate",
                                metadata = meta
                            )
                        }
                    }
                    if (canReadDist) {
                        val dMeters = b.result[DistanceRecord.DISTANCE_TOTAL]?.inMeters
                        if (dMeters != null) {
                            addSample(
                                uid = "dist_daily:$dayKey",
                                ts = bStartMs,
                                endTs = bEndMs,
                                metric = "distance_daily_agg",
                                value = dMeters,
                                unit = "m",
                                sourceApp = "health_connect_aggregate",
                                metadata = meta
                            )
                        }
                    }
                    if (canReadAcal) {
                        val aKcal = b.result[ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL]?.inKilocalories
                        if (aKcal != null) {
                            addSample(
                                uid = "acal_daily:$dayKey",
                                ts = bStartMs,
                                endTs = bEndMs,
                                metric = "active_calories_daily_agg",
                                value = aKcal,
                                unit = "kcal",
                                sourceApp = "health_connect_aggregate",
                                metadata = meta
                            )
                        }
                    }
                    if (canReadTcal) {
                        val tKcal = b.result[TotalCaloriesBurnedRecord.ENERGY_TOTAL]?.inKilocalories
                        if (tKcal != null) {
                            addSample(
                                uid = "tcal_daily:$dayKey",
                                ts = bStartMs,
                                endTs = bEndMs,
                                metric = "total_calories_daily_agg",
                                value = tKcal,
                                unit = "kcal",
                                sourceApp = "health_connect_aggregate",
                                metadata = meta
                            )
                        }
                    }
                }
                // Explicitly confirm today's sync succeeded even if user truly has 0 steps so far today
                if (canReadSteps && !sawTodaySteps) {
                    val todayStartMs = todayDate.atStartOfDay(zone).toInstant().toEpochMilli()
                    addSample(
                        uid = "steps_daily:$todayKey",
                        ts = todayStartMs,
                        endTs = now.toEpochMilli(),
                        metric = "steps_daily_agg",
                        value = 0.0,
                        unit = "steps",
                        sourceApp = "health_connect_aggregate",
                        metadata = JSONObject().put("date", todayKey).put("aggregated", true).put("emptyToday", true)
                    )
                }
            }
        }

        // 1. Steps (paginated, newest first)
        if (canReadSteps) {
            runCatching {
                val records = readAllRecords(client, StepsRecord::class, range, maxRecords = 5000)
                for (r in records) {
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

        // 2. Heart Rate (paginated, newest first so recent HR is never dropped)
        if (HealthPermission.getReadPermission(HeartRateRecord::class) in granted) {
            runCatching {
                val records = readAllRecords(client, HeartRateRecord::class, range, maxRecords = 2000)
                var count = 0
                for (r in records) {
                    val srcApp = r.metadata.dataOrigin.packageName
                    val srcDev = r.metadata.device?.model.orEmpty()
                    val step = if (r.samples.size > 60) (r.samples.size / 60).coerceAtLeast(1) else 1
                    r.samples.asReversed().forEachIndexed { idx, s ->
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
                    if (count >= 1200) break
                }
            }
        }

        // 3. Resting Heart Rate
        if (HealthPermission.getReadPermission(RestingHeartRateRecord::class) in granted) {
            runCatching {
                val records = readAllRecords(client, RestingHeartRateRecord::class, range, maxRecords = 1000)
                for (r in records) {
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
                val records = readAllRecords(client, HeartRateVariabilityRmssdRecord::class, range, maxRecords = 1000)
                for (r in records) {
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
                val records = readAllRecords(client, OxygenSaturationRecord::class, range, maxRecords = 1000)
                for (r in records) {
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
                val records = readAllRecords(client, SleepSessionRecord::class, range, maxRecords = 500)
                for (r in records) {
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

        // 7. Distance (paginated, newest first)
        if (canReadDist) {
            runCatching {
                val records = readAllRecords(client, DistanceRecord::class, range, maxRecords = 5000)
                for (r in records) {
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

        // 8. Active & Total Calories (paginated, newest first)
        if (canReadAcal) {
            runCatching {
                val records = readAllRecords(client, ActiveCaloriesBurnedRecord::class, range, maxRecords = 5000)
                for (r in records) {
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
        if (canReadTcal) {
            runCatching {
                val records = readAllRecords(client, TotalCaloriesBurnedRecord::class, range, maxRecords = 2000)
                for (r in records) {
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
                val records = readAllRecords(client, ExerciseSessionRecord::class, range, maxRecords = 500)
                for (r in records) {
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
                val records = readAllRecords(client, WeightRecord::class, range, maxRecords = 500)
                for (r in records) {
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
                val records = readAllRecords(client, RespiratoryRateRecord::class, range, maxRecords = 500)
                for (r in records) {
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
