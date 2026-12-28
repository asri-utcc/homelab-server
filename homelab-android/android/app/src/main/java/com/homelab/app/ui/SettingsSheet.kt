package com.homelab.app.ui

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.homelab.app.BuildConfig
import com.homelab.app.context.ScaleBleScanner
import com.homelab.app.core.*
import kotlinx.coroutines.launch

@Composable
fun SettingsScreen(
    vault: SecureVault,
    tunnelState: TunnelUiState,
    networkState: NetworkSnapshot,
    bgServiceState: BgServiceUiState,
    appUpdateState: AppUpdateState,
    downloadState: DownloadUiState,
    biometricAvailable: Boolean,
    permissionsRevision: Int,
    isCallRedirectionGranted: Boolean,
    canUseFullScreenIntent: Boolean,
    isBatteryOptimizationIgnored: Boolean,
    onRequestIgnoreBatteryOptimizations: () -> Unit,
    onFlushOfflineQueue: () -> Unit,
    onClearWebViewCache: () -> Unit,
    onGetDebugLogs: () -> String,
    onCheckAppUpdate: () -> Unit,
    onDownloadAppUpdate: (String, String?) -> Unit,
    onInstallDownloadedApk: () -> Unit,
    onCancelDownload: () -> Unit,
    onRequestNotificationPermission: () -> Unit,
    onRequestBluetoothPermission: () -> Unit,
    onRequestHealthConnect: () -> Unit,
    onRequestPhoneDataPermissions: () -> Unit,
    onOpenAllFilesAccess: () -> Unit,
    onTriggerPhotoIndexSync: () -> Unit,
    onRequestCallRedirectionRole: () -> Unit,
    onInsertWatchContact: (String, String) -> Unit,
    onPinCallWidget: () -> Unit,
    onOpenFullScreenSettings: () -> Unit,
    onTestIncomingCall: () -> Unit,
    onStartNativeCall: (String) -> Unit,
    onTriggerSyncNow: () -> Unit,
    onSaveAndReconnect: () -> Unit,
    onResetTailscale: () -> Unit,
    onClose: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    BackHandler(onBack = onClose)

    var targetUrl by remember { mutableStateOf(vault.targetUrl) }
    var hostname by remember { mutableStateOf(vault.deviceHostname) }
    var dashPassword by remember { mutableStateOf(vault.dashboardPassword) }
    var tsAuthKey by remember { mutableStateOf(vault.tailscaleAuthKey) }
    var biometricOn by remember { mutableStateOf(vault.biometricEnabled) }
    var btTrustOn by remember { mutableStateOf(vault.bluetoothTrustEnabled) }
    var trustedBt by remember { mutableStateOf(vault.trustedBtDevices) }
    var bgServiceOn by remember { mutableStateOf(vault.backgroundServiceEnabled) }
    var telemetryOn by remember { mutableStateOf(vault.telemetrySyncEnabled) }
    var drivingModeOn by remember { mutableStateOf(vault.drivingModeEnabled) }
    var voiceAlertsOn by remember { mutableStateOf(vault.voiceAlertsEnabled) }
    var healthOn by remember { mutableStateOf(vault.healthSyncEnabled) }
    var batterySaverMode by remember { mutableStateOf(vault.batterySaverMode) }
    var directMode by remember { mutableStateOf(vault.directMode) }
    var startPath by remember { mutableStateOf(vault.startPath) }
    var defaultCallMode by remember { mutableStateOf(vault.defaultCallMode) }
    var liveCostAlertText by remember { mutableStateOf(vault.liveCostAlertThb.toInt().toString()) }
    var watchDialOn by remember { mutableStateOf(vault.watchDialEnabled) }
    var watchDialLite by remember { mutableStateOf(vault.watchDialNumberLite) }
    var watchDialLive by remember { mutableStateOf(vault.watchDialNumberLive) }
    var preferBtAudio by remember { mutableStateOf(vault.preferBluetoothAudio) }
    var phoneBridgeOn by remember { mutableStateOf(vault.phoneBridgeEnabled) }
    var allowPhotos by remember { mutableStateOf(vault.allowPhotosAccess) }
    var allowFiles by remember { mutableStateOf(vault.allowFilesAccess) }
    var allowSms by remember { mutableStateOf(vault.allowSmsAccess) }
    var allowContacts by remember { mutableStateOf(vault.allowContactsAccess) }
    var allowCallLog by remember { mutableStateOf(vault.allowCallLogAccess) }
    var allowCalendar by remember { mutableStateOf(vault.allowCalendarAccess) }
    var photoAutoIndex by remember { mutableStateOf(vault.photoAutoIndexEnabled) }
    var excludedBuckets by remember { mutableStateOf(vault.photoExcludedBuckets) }
    var offlineQueueEnabled by remember { mutableStateOf(vault.offlineQueueEnabled) }
    var offlineQueueMaxItemsText by remember { mutableStateOf(vault.offlineQueueMaxItems.toString()) }
    var shareTargetPath by remember { mutableStateOf(vault.shareTargetPath) }
    var quickTilePath by remember { mutableStateOf(vault.quickTilePath) }
    var drivingHudEnabled by remember { mutableStateOf(vault.drivingHudEnabled) }
    var drivingHudAutoShow by remember { mutableStateOf(vault.drivingHudAutoShow) }
    var drivingHudOpacity by remember { mutableFloatStateOf(vault.drivingHudOpacity.coerceIn(0.3f, 1.0f)) }
    var geofenceEnabled by remember { mutableStateOf(vault.geofenceEnabled) }
    var geofenceRadiusText by remember { mutableStateOf(vault.geofenceRadiusM.toString()) }
    var geofenceVoiceEnabled by remember { mutableStateOf(vault.geofenceVoiceEnabled) }
    var geofenceRefreshHoursText by remember { mutableStateOf(vault.geofenceRefreshHours.toString()) }
    var scaleBleEnabled by remember { mutableStateOf(vault.scaleBleEnabled) }
    var scaleBleMac by remember { mutableStateOf(vault.scaleBleMac) }
    var notificationMirrorEnabled by remember { mutableStateOf(vault.notificationMirrorEnabled) }
    var notificationMirrorPackagesText by remember {
        mutableStateOf(vault.notificationMirrorPackages.joinToString(","))
    }
    var notificationMirrorRedactOtp by remember { mutableStateOf(vault.notificationMirrorRedactOtp) }
    val offlineQueueCount by OfflineQueue.pendingCount.collectAsState()
    val drivingUiState by DrivingModeManager.uiStateFlow.collectAsState()
    val scaleBleUi by ScaleBleScanner.statusFlow.collectAsState()
    var latencyMs by remember { mutableStateOf<Long?>(null) }
    var measuringLatency by remember { mutableStateOf(false) }
    var v19PermTick by remember { mutableIntStateOf(0) }

    LaunchedEffect(tunnelState.localProxyUrl) {
        OfflineQueue.size(context)
        val base = tunnelState.localProxyUrl
        if (base.isNotBlank() && tunnelState.status == TunnelStatus.CONNECTED) {
            measuringLatency = true
            latencyMs = AutoAuthClient.measureLatencyMs(base)
            measuringLatency = false
        }
    }

    val bgLocationPermLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) {
        v19PermTick++
    }
    val bleAndFinePermLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { grants ->
        v19PermTick++
        HomelabBackgroundService.refreshScaleBle(context)
        val fineGranted = grants[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.ACCESS_FINE_LOCATION
            ) == PackageManager.PERMISSION_GRANTED
        if (fineGranted && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val bgGranted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.ACCESS_BACKGROUND_LOCATION
            ) == PackageManager.PERMISSION_GRANTED
            if (!bgGranted) {
                bgLocationPermLauncher.launch(arrayOf(Manifest.permission.ACCESS_BACKGROUND_LOCATION))
            }
        }
    }

    var showLogDialog by remember { mutableStateOf(false) }
    var debugText by remember { mutableStateOf("") }
    var btRefreshTick by remember { mutableIntStateOf(0) }

    val btPermGranted = remember(permissionsRevision, btRefreshTick) {
        BluetoothTrustManager.hasConnectPermission(context)
    }
    val notifPermGranted = remember(permissionsRevision) {
        NotificationHelper.hasPostPermission(context)
    }
    val locPermGranted = remember(permissionsRevision) {
        TelemetryCollector.hasLocationPermission(context)
    }
    val photosPermGranted = remember(permissionsRevision) {
        PhoneDataProvider.hasPhotosPermission(context)
    }
    val allFilesPermGranted = remember(permissionsRevision) {
        PhoneDataProvider.hasAllFilesPermission(context)
    }
    val smsPermGranted = remember(permissionsRevision) {
        PhoneDataProvider.hasSmsPermission(context)
    }
    val contactsPermGranted = remember(permissionsRevision) {
        PhoneDataProvider.hasContactsPermission(context)
    }
    val callLogPermGranted = remember(permissionsRevision) {
        PhoneDataProvider.hasCallLogPermission(context)
    }
    val calendarPermGranted = remember(permissionsRevision) {
        PhoneDataProvider.hasCalendarPermission(context)
    }
    val photoBuckets = remember(photosPermGranted, permissionsRevision) {
        if (photosPermGranted) PhoneDataProvider.listPhotoBuckets(context).take(12) else emptyList()
    }
    val btDevices = remember(btPermGranted, permissionsRevision, btRefreshTick) {
        if (btPermGranted) BluetoothTrustManager.listDevices(context) else emptyList()
    }
    var healthGrantedCount by remember { mutableIntStateOf(0) }
    var healthBgGranted by remember { mutableStateOf(false) }
    val healthAvail = remember { HealthConnectManager.getAvailability(context) }

    LaunchedEffect(permissionsRevision) {
        val granted = HealthConnectManager.getGrantedPermissions(context)
        healthGrantedCount = granted.size
        healthBgGranted = HealthConnectManager.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND in granted
    }

    val startOptions = listOf(
        "/" to "Dashboard หน้าหลัก",
        "/gemini" to "AI Chat",
        "/health" to "สุขภาพ & ข้อมูลส่วนตัว",
        "/map" to "แผนที่ส่วนตัว & กล้อง/ด่าน",
        "/weight" to "โค้ชลดน้ำหนัก",
        "/khaidee" to "ฝากขายหน่อยนะ",
        "/terminal" to "Terminal ควบคุมเครื่อง",
        "/energy" to "ค่าไฟ & IoT"
    )

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(LabColors.Background)
            .statusBarsPadding()
            .navigationBarsPadding()
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text(
                text = "ตั้งค่า Homelab App",
                color = LabColors.TextPrimary,
                fontSize = 20.sp,
                fontWeight = FontWeight.Bold
            )
            IconButton(onClick = onClose) {
                Icon(Icons.Rounded.Close, contentDescription = "Close", tint = LabColors.TextSecondary)
            }
        }

        // 1. VPN & Background Notification Status Card
        Surface(
            color = LabColors.Surface,
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, LabColors.Border, RoundedCornerShape(16.dp))
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                val color = when (tunnelState.status) {
                    TunnelStatus.CONNECTED -> LabColors.Emerald
                    TunnelStatus.ERROR -> LabColors.Rose
                    TunnelStatus.NEEDS_LOGIN -> LabColors.Amber
                    else -> LabColors.Cyan
                }
                Text(
                    text = "สถานะ VPN: ${tunnelState.status.name}",
                    color = color,
                    fontWeight = FontWeight.Bold,
                    fontSize = 14.sp
                )
                Text(text = tunnelState.detail, color = LabColors.TextSecondary, fontSize = 12.sp)
                if (tunnelState.tailscaleIp.isNotBlank()) {
                    Text(text = "Tailscale IP: ${tunnelState.tailscaleIp}", color = LabColors.TextPrimary, fontSize = 12.sp)
                }
                Text(
                    text = if (bgServiceState.sseConnected) {
                        "🔔 แจ้งเตือน Native: เชื่อมต่อสดแล้ว"
                    } else {
                        "🔔 แจ้งเตือน Native: ${bgServiceState.statusLine}"
                    },
                    color = if (bgServiceState.sseConnected) LabColors.Emerald else LabColors.Amber,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Medium
                )
                Text(
                    text = "เครือข่าย: ${networkState.transport}" +
                        when {
                            measuringLatency -> " · กำลังวัด Ping..."
                            latencyMs != null -> " · Ping ${latencyMs} ms"
                            else -> ""
                        },
                    color = if (networkState.online) LabColors.Cyan else LabColors.Rose,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Medium
                )
                if (bgServiceState.lastSyncMessage.isNotBlank()) {
                    Text(
                        text = "ซิงก์ล่าสุด: ${bgServiceState.lastSyncMessage}",
                        color = LabColors.TextSecondary,
                        fontSize = 11.sp
                    )
                }

                Spacer(Modifier.height(6.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("🔋 โหมดประหยัดแบตพิเศษ", color = LabColors.TextPrimary, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                        Text(
                            "ขยายรอบซิงก์ Telemetry เป็น 30 นาทีเมื่อไม่ได้ชาร์จ (แจ้งเตือนสดและโหมดขับรถยังทำงานปกติ)",
                            color = LabColors.TextSecondary,
                            fontSize = 11.sp
                        )
                    }
                    Switch(
                        checked = batterySaverMode,
                        onCheckedChange = {
                            batterySaverMode = it
                            vault.batterySaverMode = it
                        }
                    )
                }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    OutlinedButton(
                        onClick = {
                            val base = tunnelState.localProxyUrl
                            if (base.isNotBlank()) {
                                scope.launch {
                                    measuringLatency = true
                                    latencyMs = AutoAuthClient.measureLatencyMs(base)
                                    measuringLatency = false
                                }
                            }
                        },
                        enabled = !measuringLatency && tunnelState.localProxyUrl.isNotBlank(),
                        modifier = Modifier.weight(1f),
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 6.dp)
                    ) {
                        Icon(Icons.Rounded.Speed, contentDescription = null, modifier = Modifier.size(15.dp), tint = LabColors.Cyan)
                        Spacer(Modifier.width(5.dp))
                        Text("วัด Ping", fontSize = 11.5.sp)
                    }
                    OutlinedButton(
                        onClick = onClearWebViewCache,
                        modifier = Modifier.weight(1f),
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 6.dp)
                    ) {
                        Icon(Icons.Rounded.CleaningServices, contentDescription = null, modifier = Modifier.size(15.dp), tint = LabColors.Amber)
                        Spacer(Modifier.width(5.dp))
                        Text("ล้างแคชเว็บ", fontSize = 11.5.sp)
                    }
                }

                if (!isBatteryOptimizationIgnored) {
                    Button(
                        onClick = onRequestIgnoreBatteryOptimizations,
                        colors = ButtonDefaults.buttonColors(containerColor = LabColors.Amber, contentColor = LabColors.Background),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(Icons.Rounded.BatterySaver, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("ยกเว้นประหยัดแบต (กัน HyperOS/Android ฆ่าแจ้งเตือน)", fontSize = 11.5.sp, fontWeight = FontWeight.Bold)
                    }
                } else {
                    Text(
                        text = "✅ ยกเว้นการจำกัดแบตเตอรี่แล้ว (แจ้งเตือน & สายเข้าเบื้องหลังเสถียร)",
                        color = LabColors.Emerald,
                        fontSize = 11.sp
                    )
                }
            }
        }

        // 1.5. In-App Self-Updater Card (Download & Install APK directly over embedded Tailscale)
        Surface(
            color = LabColors.Surface,
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier
                .fillMaxWidth()
                .border(
                    1.dp,
                    if (appUpdateState.hasUpdate) LabColors.Emerald.copy(alpha = 0.6f) else LabColors.Border,
                    RoundedCornerShape(16.dp)
                )
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    text = "📲 อัปเดตแอป Homelab ในตัว (v${BuildConfig.VERSION_NAME})",
                    color = if (appUpdateState.hasUpdate) LabColors.Emerald else LabColors.TextPrimary,
                    fontWeight = FontWeight.Bold,
                    fontSize = 14.sp
                )
                val statusDesc = when {
                    appUpdateState.checking -> "กำลังตรวจสอบเวอร์ชันล่าสุดบน Homelab..."
                    appUpdateState.error != null -> "ตรวจอัปเดตไม่สำเร็จ: ${appUpdateState.error}"
                    appUpdateState.hasUpdate -> {
                        val sz = if (appUpdateState.sizeBytes > 0) " (${InAppDownloadManager.formatBytes(appUpdateState.sizeBytes)})" else ""
                        "✨ มีเวอร์ชันใหม่ v${appUpdateState.latestVersion}$sz พร้อมดาวน์โหลดผ่าน VPN ในแอปและติดตั้งทันที"
                    }
                    !appUpdateState.latestVersion.isNullOrBlank() -> {
                        "ใช้เวอร์ชันล่าสุดแล้ว (เซิร์ฟเวอร์มี v${appUpdateState.latestVersion}) — โหลด APK ตรงในแอปได้โดยไม่ต้องเปิดเบราว์เซอร์หรือ Tailscale แยก"
                    }
                    else -> "ตรวจสอบและติดตั้งอัปเดต APK ผ่านท่อ Tailscale ในตัวแอปโดยตรง"
                }
                Text(
                    text = statusDesc,
                    color = if (appUpdateState.hasUpdate) LabColors.Emerald else LabColors.TextSecondary,
                    fontSize = 11.5.sp
                )

                if (downloadState.status == DownloadStatus.DOWNLOADING) {
                    Text(
                        text = "${downloadState.fileName} · ${downloadState.message}",
                        color = LabColors.Cyan,
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.Medium
                    )
                    if (downloadState.totalBytes > 0) {
                        LinearProgressIndicator(
                            progress = { (downloadState.percent / 100f).coerceIn(0f, 1f) },
                            color = LabColors.Cyan,
                            trackColor = LabColors.SurfaceElevated,
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(6.dp)
                                .clip(RoundedCornerShape(3.dp))
                        )
                    } else {
                        LinearProgressIndicator(
                            color = LabColors.Cyan,
                            trackColor = LabColors.SurfaceElevated,
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(6.dp)
                                .clip(RoundedCornerShape(3.dp))
                        )
                    }
                } else if ((downloadState.status == DownloadStatus.COMPLETED || downloadState.status == DownloadStatus.NEEDS_INSTALL_PERMISSION) && downloadState.isApk) {
                    Button(
                        onClick = onInstallDownloadedApk,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = if (downloadState.status == DownloadStatus.NEEDS_INSTALL_PERMISSION) LabColors.Amber else LabColors.Emerald,
                            contentColor = LabColors.Background
                        ),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(Icons.Rounded.InstallMobile, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text(
                            text = if (downloadState.status == DownloadStatus.NEEDS_INSTALL_PERMISSION) {
                                "เปิดสิทธิ์ติดตั้งแอปที่ไม่รู้จัก"
                            } else {
                                "ติดตั้ง ${downloadState.fileName} ทันที"
                            },
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    OutlinedButton(
                        onClick = onCheckAppUpdate,
                        enabled = !appUpdateState.checking && downloadState.status != DownloadStatus.DOWNLOADING,
                        modifier = Modifier.weight(1f),
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 8.dp)
                    ) {
                        Icon(Icons.Rounded.Refresh, contentDescription = null, modifier = Modifier.size(16.dp), tint = LabColors.Cyan)
                        Spacer(Modifier.width(6.dp))
                        Text(if (appUpdateState.checking) "กำลังตรวจ..." else "ตรวจอัปเดต", fontSize = 11.5.sp)
                    }
                    if (downloadState.status == DownloadStatus.DOWNLOADING) {
                        OutlinedButton(
                            onClick = onCancelDownload,
                            colors = ButtonDefaults.outlinedButtonColors(contentColor = LabColors.Rose),
                            modifier = Modifier.weight(1f),
                            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 8.dp)
                        ) {
                            Icon(Icons.Rounded.Close, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("ยกเลิกโหลด", fontSize = 11.5.sp)
                        }
                    } else if (!appUpdateState.downloadPath.isNullOrBlank()) {
                        Button(
                            onClick = { onDownloadAppUpdate(appUpdateState.downloadPath, appUpdateState.fileName) },
                            colors = ButtonDefaults.buttonColors(
                                containerColor = if (appUpdateState.hasUpdate) LabColors.Emerald else LabColors.SurfaceElevated,
                                contentColor = if (appUpdateState.hasUpdate) LabColors.Background else LabColors.TextPrimary
                            ),
                            shape = RoundedCornerShape(10.dp),
                            modifier = Modifier.weight(1f),
                            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 8.dp)
                        ) {
                            Icon(Icons.Rounded.SystemUpdate, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text(
                                text = if (appUpdateState.hasUpdate) "อัปเดต v${appUpdateState.latestVersion}" else "โหลด v${appUpdateState.latestVersion}",
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.Bold
                            )
                        }
                    }
                }
            }
        }

        // 2. Bluetooth Device Trust Card (REDMI Watch 6 & Future Smart Ring)
        Surface(
            color = LabColors.Surface,
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, LabColors.Cyan.copy(alpha = 0.35f), RoundedCornerShape(16.dp))
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            "⌚ Bluetooth Device Trust (REDMI Watch 6)",
                            color = LabColors.Cyan,
                            fontWeight = FontWeight.Bold,
                            fontSize = 14.sp
                        )
                        Text(
                            "ปลดล็อกแอปอัตโนมัติโดยไม่ต้องสแกนนิ้ว เมื่อนาฬิกา/แหวนที่เลือกเชื่อมต่ออยู่กับมือถือ",
                            color = LabColors.TextSecondary,
                            fontSize = 11.5.sp
                        )
                    }
                    Switch(
                        checked = btTrustOn,
                        onCheckedChange = { btTrustOn = it }
                    )
                }

                if (!btPermGranted) {
                    OutlinedButton(
                        onClick = onRequestBluetoothPermission,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(Icons.Rounded.Bluetooth, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text("อนุญาตสิทธิ์ Bluetooth เพื่อเลือก REDMI Watch 6")
                    }
                } else {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text(
                            text = "เลือกอุปกรณ์ที่เชื่อถือ (${trustedBt.size} เครื่อง)",
                            color = LabColors.TextPrimary,
                            fontSize = 12.5.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                        TextButton(onClick = { btRefreshTick++ }) {
                            Text("สแกนใหม่", fontSize = 12.sp, color = LabColors.Cyan)
                        }
                    }

                    if (btDevices.isEmpty()) {
                        Text(
                            text = "ไม่พบอุปกรณ์ Bluetooth ที่จับคู่ไว้ (กรุณาเปิด Bluetooth และเชื่อมต่อ REDMI Watch 6 ใน Mi Fitness)",
                            color = LabColors.TextSecondary,
                            fontSize = 12.sp
                        )
                    } else {
                        val selectedAddrs = trustedBt.map { it.address.uppercase() }.toSet()
                        btDevices.take(10).forEach { dev ->
                            val isSelected = dev.address.uppercase() in selectedAddrs
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(if (isSelected) LabColors.Cyan.copy(alpha = 0.14f) else LabColors.SurfaceElevated)
                                    .border(
                                        1.dp,
                                        if (isSelected) LabColors.Cyan.copy(alpha = 0.6f) else LabColors.Border,
                                        RoundedCornerShape(12.dp)
                                    )
                                    .clickable {
                                        trustedBt = if (isSelected) {
                                            trustedBt.filterNot { it.address.equals(dev.address, ignoreCase = true) }
                                        } else {
                                            trustedBt + TrustedBtDevice(name = dev.name, address = dev.address)
                                        }
                                    }
                                    .padding(horizontal = 12.dp, vertical = 10.dp)
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                                    modifier = Modifier.weight(1f)
                                ) {
                                    Icon(
                                        imageVector = if (dev.isWearable) Icons.Rounded.Watch else Icons.Rounded.Bluetooth,
                                        contentDescription = null,
                                        tint = if (dev.connected) LabColors.Emerald else LabColors.TextSecondary,
                                        modifier = Modifier.size(20.dp)
                                    )
                                    Column {
                                        Text(
                                            text = dev.name,
                                            color = LabColors.TextPrimary,
                                            fontSize = 13.sp,
                                            fontWeight = if (dev.isRedmiWatch6) FontWeight.Bold else FontWeight.Medium
                                        )
                                        Text(
                                            text = "${if (dev.connected) "🟢 เชื่อมต่ออยู่" else "⚪ ไม่ได้เชื่อมต่อ"} · ${dev.address}",
                                            color = if (dev.connected) LabColors.Emerald else LabColors.TextSecondary,
                                            fontSize = 11.sp
                                        )
                                    }
                                }
                                Checkbox(
                                    checked = isSelected,
                                    onCheckedChange = { checked ->
                                        trustedBt = if (checked) {
                                            trustedBt + TrustedBtDevice(name = dev.name, address = dev.address)
                                        } else {
                                            trustedBt.filterNot { it.address.equals(dev.address, ignoreCase = true) }
                                        }
                                    }
                                )
                            }
                        }
                    }
                }
            }
        }

        ChargeDiagCard()

        // 3. Notifications, Telemetry & Health Connect Card
        Surface(
            color = LabColors.Surface,
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, LabColors.Emerald.copy(alpha = 0.35f), RoundedCornerShape(16.dp))
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    "🩺 แจ้งเตือน Native · Telemetry มือถือ · สุขภาพ",
                    color = LabColors.Emerald,
                    fontWeight = FontWeight.Bold,
                    fontSize = 14.sp
                )

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("บริการแจ้งเตือนเบื้องหลัง (Native Push)", color = LabColors.TextPrimary, fontSize = 13.5.sp)
                        Text(
                            "เด้งแจ้งเตือนทันทีเมื่อวาฮิดคิดเสร็จ แม้ปิดหน้าจอหรือสลับแอป",
                            color = LabColors.TextSecondary,
                            fontSize = 11.sp
                        )
                    }
                    Switch(checked = bgServiceOn, onCheckedChange = { bgServiceOn = it })
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("เก็บ Telemetry มือถือลงฐานข้อมูล", color = LabColors.TextPrimary, fontSize = 13.5.sp)
                        Text(
                            "GPS (${if (locPermGranted) "อนุญาตแล้ว" else "รอสิทธิ์"}), แบตเตอรี่, RAM, พื้นที่, Wi-Fi, Bluetooth",
                            color = LabColors.TextSecondary,
                            fontSize = 11.sp
                        )
                    }
                    Switch(checked = telemetryOn, onCheckedChange = { telemetryOn = it })
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("🚗 โหมดขับรถ (แผนที่ส่วนตัว)", color = LabColors.TextPrimary, fontSize = 13.5.sp)
                        val ds = drivingUiState
                        Text(
                            if (ds.active) "กำลังขับ (${ds.lastSpeedKmh ?: 0} กม./ชม.) · ส่งพิกัดแล้ว ${ds.sent} จุด${if (ds.lastError.isNotBlank()) " · ⚠️ ${ds.lastError}" else ""}"
                            else "ขับเร็วกว่า ~20 กม./ชม. หรือเชื่อม Bluetooth รถ → ส่ง GPS ถี่ เพื่อเตือนกล้อง/ด่าน 2 กม. ล่วงหน้า",
                            color = LabColors.TextSecondary,
                            fontSize = 11.sp
                        )
                    }
                    Switch(checked = drivingModeOn, onCheckedChange = { drivingModeOn = it })
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("🔊 พูดเตือนกล้อง/ด่านตรวจ", color = LabColors.TextPrimary, fontSize = 13.5.sp)
                        Text("อ่านออกเสียงผ่านลำโพงรถ (ลดเสียงเพลงชั่วคราว)", color = LabColors.TextSecondary, fontSize = 11.sp)
                    }
                    Switch(checked = voiceAlertsOn, onCheckedChange = { voiceAlertsOn = it })
                }

                if (drivingModeOn && locPermGranted) {
                    OutlinedButton(
                        onClick = {
                            runCatching {
                                context.startActivity(
                                    android.content.Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
                                        .setData(android.net.Uri.parse("package:${context.packageName}"))
                                        .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
                                )
                            }
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text("📍 ตั้งตำแหน่งเป็น \"อนุญาตตลอดเวลา\" (ให้โหมดขับรถทำงานตอนจอดับ)", fontSize = 12.sp)
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("ซิงก์ข้อมูลสุขภาพ (Mi Fitness → Health Connect)", color = LabColors.TextPrimary, fontSize = 13.5.sp)
                        Text(
                            when {
                                healthAvail != HealthConnectAvailability.AVAILABLE -> "ยังไม่ได้ติดตั้งแอป Health Connect"
                                healthGrantedCount > 0 && healthBgGranted -> "🟢 เชื่อมต่อแล้ว ($healthGrantedCount สิทธิ์ · อ่านเบื้องหลังได้)"
                                healthGrantedCount > 0 -> "🟡 เชื่อมแล้ว ($healthGrantedCount สิทธิ์) — กดเชื่อมอีกครั้งเพื่อเปิดอ่านเบื้องหลัง"
                                else -> "⚪ กดปุ่มเชื่อม Health Connect ด้านล่างเพื่ออนุญาต"
                            },
                            color = when {
                                healthGrantedCount > 0 && healthBgGranted -> LabColors.Emerald
                                else -> LabColors.Amber
                            },
                            fontSize = 11.sp
                        )
                    }
                    Switch(checked = healthOn, onCheckedChange = { healthOn = it })
                }

                if (!notifPermGranted) {
                    Button(
                        onClick = onRequestNotificationPermission,
                        colors = ButtonDefaults.buttonColors(containerColor = LabColors.Amber, contentColor = LabColors.Background),
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(Icons.Rounded.NotificationsActive, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text("เปิดสิทธิ์การแจ้งเตือน Android (จำเป็น)", fontWeight = FontWeight.Bold)
                    }
                }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    OutlinedButton(
                        onClick = onRequestHealthConnect,
                        modifier = Modifier.weight(1f),
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 8.dp)
                    ) {
                        Icon(Icons.Rounded.Favorite, contentDescription = null, modifier = Modifier.size(16.dp), tint = LabColors.Rose)
                        Spacer(Modifier.width(6.dp))
                        Text("เชื่อม Health Connect", fontSize = 11.5.sp)
                    }
                    OutlinedButton(
                        onClick = onTriggerSyncNow,
                        modifier = Modifier.weight(1f),
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 8.dp)
                    ) {
                        Icon(Icons.Rounded.Sync, contentDescription = null, modifier = Modifier.size(16.dp), tint = LabColors.Cyan)
                        Spacer(Modifier.width(6.dp))
                        Text("ซิงก์ข้อมูลตอนนี้", fontSize = 11.5.sp)
                    }
                }
            }
        }

        // 3.5. Native Wahid Voice Call, Widget & REDMI Watch 6 Magic Dial Card
        Surface(
            color = LabColors.Surface,
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, LabColors.Amber.copy(alpha = 0.45f), RoundedCornerShape(16.dp))
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    "📞 โทรหาวาฮิด · REDMI Watch 6 · Widget ~3 วิ",
                    color = LabColors.Amber,
                    fontWeight = FontWeight.Bold,
                    fontSize = 14.sp
                )
                Text(
                    "โทรคุยและสั่งงานวาฮิดได้เหมือน LINE/Messenger สลับโหมดฟรี ↔ Gemini Live กลางสายด้วยเสียงได้ทันที",
                    color = LabColors.TextSecondary,
                    fontSize = 11.5.sp
                )

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    OutlinedButton(
                        onClick = { defaultCallMode = "lite" },
                        modifier = Modifier.weight(1f),
                        colors = ButtonDefaults.outlinedButtonColors(
                            containerColor = if (defaultCallMode == "lite") LabColors.Emerald.copy(alpha = 0.2f) else LabColors.Surface,
                            contentColor = if (defaultCallMode == "lite") LabColors.Emerald else LabColors.TextSecondary
                        )
                    ) {
                        Text("💚 เริ่มต้นฟรี (Lite)", fontSize = 11.5.sp, fontWeight = FontWeight.Bold)
                    }
                    OutlinedButton(
                        onClick = { defaultCallMode = "live" },
                        modifier = Modifier.weight(1f),
                        colors = ButtonDefaults.outlinedButtonColors(
                            containerColor = if (defaultCallMode == "live") LabColors.Amber.copy(alpha = 0.2f) else LabColors.Surface,
                            contentColor = if (defaultCallMode == "live") LabColors.Amber else LabColors.TextSecondary
                        )
                    ) {
                        Text("⚡ เริ่มต้น Live", fontSize = 11.5.sp, fontWeight = FontWeight.Bold)
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("ส่งเสียงออก Bluetooth (Watch 6 / หูฟัง) อัตโนมัติ", color = LabColors.TextPrimary, fontSize = 13.sp)
                        Text("เมื่อเชื่อมต่ออยู่จะส่งเสียงพูด-ไมค์เข้าสาย HFP ทันที", color = LabColors.TextSecondary, fontSize = 11.sp)
                    }
                    Switch(checked = preferBtAudio, onCheckedChange = { preferBtAudio = it })
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("⌚ ดักเบอร์โทรจากหน้าปัด REDMI Watch 6", color = LabColors.TextPrimary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                        Text(
                            if (isCallRedirectionGranted) {
                                "🟢 เปิดสิทธิ์ Call Redirection แล้ว (โทรเบอร์จำลองเสีย 0 บาท)"
                            } else {
                                "⚪ กดปุ่มเปิดสิทธิ์ด้านล่างเพื่อดักสายจากนาฬิกา"
                            },
                            color = if (isCallRedirectionGranted) LabColors.Emerald else LabColors.Amber,
                            fontSize = 11.sp
                        )
                    }
                    Switch(checked = watchDialOn, onCheckedChange = { watchDialOn = it })
                }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    OutlinedTextField(
                        value = watchDialLite,
                        onValueChange = { watchDialLite = it.filter { ch -> ch.isDigit() } },
                        label = { Text("เบอร์โทรฟรี (Lite)") },
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                    OutlinedTextField(
                        value = watchDialLive,
                        onValueChange = { watchDialLive = it.filter { ch -> ch.isDigit() } },
                        label = { Text("เบอร์โทร Live") },
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                }

                OutlinedTextField(
                    value = liveCostAlertText,
                    onValueChange = { liveCostAlertText = it.filter(Char::isDigit) },
                    label = { Text("เตือนงบ Gemini Live ทุกๆ (บาท)") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                if (!isCallRedirectionGranted) {
                    Button(
                        onClick = onRequestCallRedirectionRole,
                        colors = ButtonDefaults.buttonColors(containerColor = LabColors.Amber, contentColor = LabColors.Background),
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(Icons.Rounded.Watch, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text("เปิดสิทธิ์ดักเบอร์นาฬิกา (Call Redirection)", fontWeight = FontWeight.Bold)
                    }
                }

                if (!canUseFullScreenIntent) {
                    OutlinedButton(
                        onClick = onOpenFullScreenSettings,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(Icons.Rounded.NotificationsActive, contentDescription = null, modifier = Modifier.size(16.dp), tint = LabColors.Rose)
                        Spacer(Modifier.width(6.dp))
                        Text("เปิดสิทธิ์สายเรียกเข้าเต็มจอ (Full-Screen Intent)", fontSize = 11.5.sp)
                    }
                }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    OutlinedButton(
                        onClick = {
                            onInsertWatchContact(
                                watchDialLite.ifBlank { SecureVault.DEFAULT_WATCH_DIAL_LITE },
                                "วาฮิด (Homelab)"
                            )
                        },
                        modifier = Modifier.weight(1f),
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 8.dp)
                    ) {
                        Icon(Icons.Rounded.PersonAdd, contentDescription = null, modifier = Modifier.size(16.dp), tint = LabColors.Cyan)
                        Spacer(Modifier.width(6.dp))
                        Text("สร้างรายชื่อ Watch 6", fontSize = 11.sp)
                    }
                    OutlinedButton(
                        onClick = onPinCallWidget,
                        modifier = Modifier.weight(1f),
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 8.dp)
                    ) {
                        Icon(Icons.Rounded.Widgets, contentDescription = null, modifier = Modifier.size(16.dp), tint = LabColors.Emerald)
                        Spacer(Modifier.width(6.dp))
                        Text("เพิ่ม Widget หน้าโฮม", fontSize = 11.sp)
                    }
                }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    OutlinedButton(
                        onClick = { onStartNativeCall(defaultCallMode) },
                        modifier = Modifier.weight(1f),
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 8.dp)
                    ) {
                        Icon(Icons.Rounded.Call, contentDescription = null, modifier = Modifier.size(16.dp), tint = LabColors.Emerald)
                        Spacer(Modifier.width(6.dp))
                        Text("ลองโทรออกทันที", fontSize = 11.5.sp)
                    }
                    OutlinedButton(
                        onClick = onTestIncomingCall,
                        modifier = Modifier.weight(1f),
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 8.dp)
                    ) {
                        Icon(Icons.Rounded.RingVolume, contentDescription = null, modifier = Modifier.size(16.dp), tint = LabColors.Amber)
                        Spacer(Modifier.width(6.dp))
                        Text("ทดสอบสายเรียกเข้า", fontSize = 11.5.sp)
                    }
                }
            }
        }

        // 4. Start page selector
        Surface(
            color = LabColors.Surface,
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, LabColors.Border, RoundedCornerShape(16.dp))
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("หน้าเริ่มต้นเมื่อเปิดแอป", color = LabColors.TextPrimary, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                startOptions.forEach { (path, label) ->
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { startPath = path }
                    ) {
                        RadioButton(
                            selected = startPath == path,
                            onClick = { startPath = path }
                        )
                        Text(label, color = LabColors.TextPrimary, fontSize = 13.sp)
                    }
                }
            }
        }

        // 4.5. Phone Knowledge & Photo Memory Bridge (v1.3.0)
        Surface(
            color = LabColors.Surface,
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, LabColors.Emerald.copy(alpha = 0.4f), RoundedCornerShape(16.dp))
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            "📸 ค้นหาข้อมูลบนมือถือ (รูปภาพ / PDF / SMS)",
                            color = LabColors.Emerald,
                            fontWeight = FontWeight.Bold,
                            fontSize = 14.sp
                        )
                        Text(
                            "ให้วาฮิดค้นหารูปถ่าย (บัตรจอดรถ, เบอร์โทร, สลิป), ไฟล์ PDF, SMS, รายชื่อ, ประวัติสาย และปฏิทินบนเครื่องนี้ได้",
                            color = LabColors.TextSecondary,
                            fontSize = 11.5.sp
                        )
                    }
                    Switch(checked = phoneBridgeOn, onCheckedChange = { phoneBridgeOn = it })
                }

                val permSummary = listOf(
                    "รูปภาพ" to photosPermGranted,
                    "ไฟล์/PDF" to allFilesPermGranted,
                    "SMS" to smsPermGranted,
                    "รายชื่อ" to contactsPermGranted,
                    "ประวัติสาย" to callLogPermGranted,
                    "ปฏิทิน" to calendarPermGranted
                ).joinToString(" · ") { (lbl, ok) -> if (ok) "✅ $lbl" else "⬜ $lbl" }

                Text(
                    text = permSummary,
                    color = LabColors.TextSecondary,
                    fontSize = 11.sp
                )

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    Button(
                        onClick = onRequestPhoneDataPermissions,
                        colors = ButtonDefaults.buttonColors(containerColor = LabColors.Emerald, contentColor = LabColors.Background),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.weight(1f),
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 8.dp)
                    ) {
                        Text("ขอสิทธิ์รูป/SMS/รายชื่อ", fontSize = 11.sp, fontWeight = FontWeight.Bold)
                    }
                    OutlinedButton(
                        onClick = onOpenAllFilesAccess,
                        modifier = Modifier.weight(1f),
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 8.dp)
                    ) {
                        Text(if (allFilesPermGranted) "ไฟล์/PDF พร้อม ✅" else "เปิดสิทธิ์ไฟล์/PDF", fontSize = 11.sp)
                    }
                }

                if (phoneBridgeOn) {
                    HorizontalDivider(color = LabColors.Border)
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text("อนุญาตค้นหารูปภาพ (Photos & EXIF GPS)", color = LabColors.TextPrimary, fontSize = 12.5.sp)
                        Switch(checked = allowPhotos, onCheckedChange = { allowPhotos = it })
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("ซิงก์ดัชนี OCR รูปภาพอัตโนมัติ", color = LabColors.TextPrimary, fontSize = 12.5.sp)
                            Text("ทำตอนชาร์จ + Wi-Fi เพื่อค้นย้อนหลังแบบไม่จำวัน", color = LabColors.TextSecondary, fontSize = 10.5.sp)
                        }
                        Switch(checked = photoAutoIndex, onCheckedChange = { photoAutoIndex = it })
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text("อนุญาตค้นไฟล์เอกสาร & PDF", color = LabColors.TextPrimary, fontSize = 12.5.sp)
                        Switch(checked = allowFiles, onCheckedChange = { allowFiles = it })
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text("อนุญาตค้น SMS", color = LabColors.TextPrimary, fontSize = 12.5.sp)
                        Switch(checked = allowSms, onCheckedChange = { allowSms = it })
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text("อนุญาตค้นรายชื่อผู้ติดต่อ", color = LabColors.TextPrimary, fontSize = 12.5.sp)
                        Switch(checked = allowContacts, onCheckedChange = { allowContacts = it })
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text("อนุญาตค้นประวัติการโทร & ปฏิทิน", color = LabColors.TextPrimary, fontSize = 12.5.sp)
                        Switch(
                            checked = allowCallLog && allowCalendar,
                            onCheckedChange = {
                                allowCallLog = it
                                allowCalendar = it
                            }
                        )
                    }

                    if (photoBuckets.isNotEmpty()) {
                        HorizontalDivider(color = LabColors.Border)
                        Text(
                            "📁 โฟลเดอร์รูปภาพ (แตะเพื่อเปิด/ยกเว้นโฟลเดอร์ส่วนตัว):",
                            color = LabColors.TextSecondary,
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.Medium
                        )
                        photoBuckets.forEach { bucket ->
                            val isExcluded = excludedBuckets.contains(bucket.name)
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(if (isExcluded) LabColors.Rose.copy(alpha = 0.12f) else LabColors.SurfaceElevated)
                                    .clickable {
                                        excludedBuckets = if (isExcluded) {
                                            excludedBuckets - bucket.name
                                        } else {
                                            excludedBuckets + bucket.name
                                        }
                                    }
                                    .padding(horizontal = 10.dp, vertical = 7.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Text(
                                    text = "${if (isExcluded) "🚫" else "✅"} ${bucket.name} (${bucket.count} รูป)",
                                    color = if (isExcluded) LabColors.Rose else LabColors.TextPrimary,
                                    fontSize = 12.sp
                                )
                                Text(
                                    text = if (isExcluded) "ยกเว้นอยู่" else "อนุญาต",
                                    color = if (isExcluded) LabColors.Rose else LabColors.Emerald,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                    }

                    OutlinedButton(
                        onClick = {
                            vault.phoneBridgeEnabled = phoneBridgeOn
                            vault.allowPhotosAccess = allowPhotos
                            vault.photoAutoIndexEnabled = photoAutoIndex
                            vault.photoExcludedBuckets = excludedBuckets
                            onTriggerPhotoIndexSync()
                        },
                        enabled = photosPermGranted && allowPhotos,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(Icons.Rounded.PhotoLibrary, contentDescription = null, modifier = Modifier.size(16.dp), tint = LabColors.Cyan)
                        Spacer(Modifier.width(8.dp))
                        Text("ซิงก์ดัชนีรูปภาพ & OCR เดี๋ยวนี้", fontSize = 12.sp)
                    }
                }
            }
        }

        // 5. Security & Connection fields
        Surface(
            color = LabColors.Surface,
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, LabColors.Border, RoundedCornerShape(16.dp))
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text("สแกนนิ้ว / ใบหน้าตอนเปิดแอป", color = LabColors.TextPrimary, fontSize = 14.sp)
                    Switch(
                        checked = biometricOn,
                        onCheckedChange = { biometricOn = it },
                        enabled = biometricAvailable
                    )
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("โหมดต่อตรง (ปิด Tailscale ในแอป)", color = LabColors.TextPrimary, fontSize = 14.sp)
                        Text(
                            "ใช้เฉพาะตอนอยู่ Wi-Fi บ้าน (http://192.168.1.123) หรือเปิดแอป Tailscale ภายนอกไว้แล้ว",
                            color = LabColors.TextSecondary,
                            fontSize = 11.sp
                        )
                    }
                    Switch(
                        checked = directMode,
                        onCheckedChange = { on ->
                            directMode = on
                            if (!on && targetUrl.contains("192.168.1.123")) {
                                targetUrl = SecureVault.DEFAULT_TARGET_URL
                            }
                        }
                    )
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    OutlinedButton(
                        onClick = {
                            directMode = false
                            targetUrl = SecureVault.DEFAULT_TARGET_URL
                        },
                        modifier = Modifier.weight(1f),
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 6.dp)
                    ) {
                        Text("ใช้ Tailscale ในแอป (ทุกที่)", fontSize = 11.sp)
                    }
                    OutlinedButton(
                        onClick = {
                            directMode = true
                            targetUrl = "http://192.168.1.123"
                        },
                        modifier = Modifier.weight(1f),
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 6.dp)
                    ) {
                        Text("Wi-Fi บ้าน (Direct LAN)", fontSize = 11.sp)
                    }
                }

                if (directMode && targetUrl.contains(".ts.net")) {
                    Text(
                        text = "⚠️ หมายเหตุ: โดเมน .ts.net ในโหมดต่อตรงจะใช้ได้เฉพาะเมื่อเปิดแอป Tailscale ปกติค้างไว้เท่านั้น",
                        color = LabColors.Amber,
                        fontSize = 11.sp
                    )
                }

                OutlinedTextField(
                    value = dashPassword,
                    onValueChange = { dashPassword = it },
                    label = { Text("รหัสผ่าน Dashboard (Auto-Login)") },
                    visualTransformation = PasswordVisualTransformation(),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = targetUrl,
                    onValueChange = { targetUrl = it },
                    label = { Text("Homelab URL") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = hostname,
                    onValueChange = { hostname = it },
                    label = { Text("ชื่ออุปกรณ์บน Tailnet") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = tsAuthKey,
                    onValueChange = { tsAuthKey = it },
                    label = { Text("Tailscale Auth Key (ไม่บังคับ)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        }

        // ฟีเจอร์ใหม่ v1.9 Card
        Surface(
            color = LabColors.Surface,
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, LabColors.Cyan.copy(alpha = 0.35f), RoundedCornerShape(16.dp))
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    "✨ ฟีเจอร์ใหม่ v1.9",
                    color = LabColors.Cyan,
                    fontWeight = FontWeight.Bold,
                    fontSize = 14.sp
                )

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("เก็บคิวออฟไลน์ลงเครื่อง", color = LabColors.TextPrimary, fontSize = 13.5.sp)
                        Text(
                            "บันทึกพิกัดและข้อมูลที่ส่งไม่สำเร็จลงไฟล์ แล้วส่งซ้ำเมื่อออนไลน์",
                            color = LabColors.TextSecondary,
                            fontSize = 11.sp
                        )
                    }
                    Switch(
                        checked = offlineQueueEnabled,
                        onCheckedChange = {
                            offlineQueueEnabled = it
                            vault.offlineQueueEnabled = it
                        }
                    )
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        "คิวออฟไลน์: $offlineQueueCount รายการ",
                        color = LabColors.TextPrimary,
                        fontSize = 13.sp
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (offlineQueueCount > 0) {
                            OutlinedButton(
                                onClick = onFlushOfflineQueue,
                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp)
                            ) {
                                Text("ส่งตอนนี้", fontSize = 11.5.sp, color = LabColors.Emerald)
                            }
                        }
                        OutlinedButton(
                            onClick = { OfflineQueue.clear(context) },
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp)
                        ) {
                            Text("ล้างคิว", fontSize = 11.5.sp)
                        }
                    }
                }

                OutlinedTextField(
                    value = offlineQueueMaxItemsText,
                    onValueChange = { offlineQueueMaxItemsText = it.filter(Char::isDigit) },
                    label = { Text("จำนวนคิวออฟไลน์สูงสุด (รายการ)") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                OutlinedTextField(
                    value = shareTargetPath,
                    onValueChange = { shareTargetPath = it },
                    label = { Text("หน้าปลายทางเมื่อแชร์เข้าแอป") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                OutlinedTextField(
                    value = quickTilePath,
                    onValueChange = { quickTilePath = it },
                    label = { Text("หน้าทางลัดปุ่มด่วนแถบแจ้งเตือน") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("เปิดหน้าต่างลอยบอกความเร็วขณะขับรถ", color = LabColors.TextPrimary, fontSize = 13.5.sp)
                        Text(
                            "แสดงความเร็วและระยะเตือนกล้องหรือด่านทับบนหน้าจอ",
                            color = LabColors.TextSecondary,
                            fontSize = 11.sp
                        )
                    }
                    Switch(
                        checked = drivingHudEnabled,
                        onCheckedChange = {
                            drivingHudEnabled = it
                            vault.drivingHudEnabled = it
                        }
                    )
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("แสดงหน้าต่างลอยอัตโนมัติเมื่อออกรถ", color = LabColors.TextPrimary, fontSize = 13.5.sp)
                        Text(
                            "เปิดหน้าต่างลอยเองเมื่อเข้าโหมดขับรถ และซ่อนเมื่อจอดนิ่ง",
                            color = LabColors.TextSecondary,
                            fontSize = 11.sp
                        )
                    }
                    Switch(
                        checked = drivingHudAutoShow,
                        onCheckedChange = {
                            drivingHudAutoShow = it
                            vault.drivingHudAutoShow = it
                        }
                    )
                }

                Column(modifier = Modifier.fillMaxWidth()) {
                    Text(
                        "ความทึบหน้าต่างลอยขณะขับรถ: ${(drivingHudOpacity * 100).toInt()}%",
                        color = LabColors.TextPrimary,
                        fontSize = 13.sp
                    )
                    Slider(
                        value = drivingHudOpacity,
                        onValueChange = { drivingHudOpacity = it },
                        onValueChangeFinished = {
                            vault.drivingHudOpacity = drivingHudOpacity.coerceIn(0.3f, 1.0f)
                        },
                        valueRange = 0.3f..1.0f,
                        modifier = Modifier.fillMaxWidth()
                    )
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("เปิดรั้วพิกัดสถานที่สำคัญ", color = LabColors.TextPrimary, fontSize = 13.5.sp)
                        Text(
                            "ตรวจจับการเข้าและออกจากสถานที่ที่บันทึกไว้ในแผนที่ส่วนตัว",
                            color = LabColors.TextSecondary,
                            fontSize = 11.sp
                        )
                    }
                    Switch(
                        checked = geofenceEnabled,
                        onCheckedChange = {
                            geofenceEnabled = it
                            vault.geofenceEnabled = it
                        }
                    )
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("พูดแจ้งเตือนเมื่อเข้าหรือออกสถานที่", color = LabColors.TextPrimary, fontSize = 13.5.sp)
                        Text(
                            "ให้วาฮิดพูดต้อนรับหรือแจ้งเตือนด้วยเสียงภาษาไทย",
                            color = LabColors.TextSecondary,
                            fontSize = 11.sp
                        )
                    }
                    Switch(
                        checked = geofenceVoiceEnabled,
                        onCheckedChange = {
                            geofenceVoiceEnabled = it
                            vault.geofenceVoiceEnabled = it
                        }
                    )
                }

                OutlinedTextField(
                    value = geofenceRadiusText,
                    onValueChange = { geofenceRadiusText = it.filter(Char::isDigit) },
                    label = { Text("รัศมีตรวจจับสถานที่ (เมตร)") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                OutlinedTextField(
                    value = geofenceRefreshHoursText,
                    onValueChange = { geofenceRefreshHoursText = it.filter(Char::isDigit) },
                    label = { Text("รอบอัปเดตรายชื่อสถานที่ (ชั่วโมง)") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("รับค่าน้ำหนักจากเครื่องชั่งอัตโนมัติ", color = LabColors.TextPrimary, fontSize = 13.5.sp)
                        Text(
                            "สแกนสัญญาณบลูทูธพลังงานต่ำจากเครื่องชั่งน้ำหนักในบ้าน",
                            color = LabColors.TextSecondary,
                            fontSize = 11.sp
                        )
                    }
                    Switch(
                        checked = scaleBleEnabled,
                        onCheckedChange = {
                            scaleBleEnabled = it
                            vault.scaleBleEnabled = it
                            HomelabBackgroundService.refreshScaleBle(context)
                        }
                    )
                }

                val scaleStatusText = when {
                    !scaleBleEnabled -> "ปิดอยู่"
                    !ScaleBleScanner.hasBleScanPermission(context) -> "⚠️ ยังไม่ได้รับสิทธิ์สแกนบลูทูธ (BLUETOOTH_SCAN)"
                    !scaleBleUi.bluetoothOn -> "⚠️ บลูทูธปิดอยู่"
                    scaleBleUi.scanning -> buildString {
                        append("🟢 กำลังสแกน (${scaleBleUi.scanMode}) · รีเฟรช ${scaleBleUi.refreshCount} รอบ")
                        if (scaleBleUi.lastSeenAt > 0L) {
                            val secAgo = ((System.currentTimeMillis() - scaleBleUi.lastSeenAt) / 1000L).coerceAtLeast(0L)
                            append(" · พบเครื่องชั่ง ${secAgo} วิก่อน")
                            scaleBleUi.lastRssi?.let { append(" (${it} dBm)") }
                        } else {
                            append(" · ยังไม่พบสัญญาณเครื่องชั่ง")
                        }
                    }
                    else -> "🟡 หยุดสแกน (${scaleBleUi.scanMode})"
                }
                Text(
                    scaleStatusText,
                    color = if (scaleBleUi.scanning) LabColors.Emerald else LabColors.Amber,
                    fontSize = 11.sp
                )

                OutlinedButton(
                    onClick = {
                        vault.scaleBleEnabled = scaleBleEnabled
                        vault.scaleBleMac = scaleBleMac
                        HomelabBackgroundService.boostScaleScan(context, 60)
                    },
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text("⚡ เร่งสแกนเครื่องชั่ง S400 ตอนนี้ (60 วิ)", fontSize = 12.sp)
                }

                OutlinedTextField(
                    value = scaleBleMac,
                    onValueChange = { scaleBleMac = it },
                    label = { Text("รหัสอุปกรณ์บลูทูธเครื่องชั่งน้ำหนัก") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("ส่งต่อการแจ้งเตือนแอปแชทให้วาฮิด", color = LabColors.TextPrimary, fontSize = 13.5.sp)
                        Text(
                            "เปิดเมื่ออนุญาตให้ซิงก์ข้อความแจ้งเตือนจากแอปที่ระบุไว้เท่านั้น",
                            color = LabColors.TextSecondary,
                            fontSize = 11.sp
                        )
                    }
                    Switch(
                        checked = notificationMirrorEnabled,
                        onCheckedChange = {
                            notificationMirrorEnabled = it
                            vault.notificationMirrorEnabled = it
                        }
                    )
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("ซ่อนรหัสยืนยันตัวตนในแจ้งเตือน", color = LabColors.TextPrimary, fontSize = 13.5.sp)
                        Text(
                            "ปิดบังรหัสตัวเลขชั่วคราวก่อนส่งข้อมูลขึ้นเซิร์ฟเวอร์",
                            color = LabColors.TextSecondary,
                            fontSize = 11.sp
                        )
                    }
                    Switch(
                        checked = notificationMirrorRedactOtp,
                        onCheckedChange = {
                            notificationMirrorRedactOtp = it
                            vault.notificationMirrorRedactOtp = it
                        }
                    )
                }

                OutlinedTextField(
                    value = notificationMirrorPackagesText,
                    onValueChange = { notificationMirrorPackagesText = it },
                    label = { Text("รายชื่อแพ็กเกจแอปที่ซิงก์แจ้งเตือน (คั่นด้วยจุลภาค)") },
                    modifier = Modifier.fillMaxWidth()
                )

                val overlayAllowed = remember(permissionsRevision, v19PermTick) {
                    Settings.canDrawOverlays(context)
                }
                val notifListenerAllowed = remember(permissionsRevision, v19PermTick) {
                    runCatching {
                        Settings.Secure.getString(
                            context.contentResolver,
                            "enabled_notification_listeners"
                        )?.contains(context.packageName) == true
                    }.getOrDefault(false)
                }
                val bleAllowed = remember(permissionsRevision, v19PermTick) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                        ContextCompat.checkSelfPermission(
                            context,
                            Manifest.permission.BLUETOOTH_SCAN
                        ) == PackageManager.PERMISSION_GRANTED
                    } else {
                        true
                    }
                }
                val bgLocAllowed = remember(permissionsRevision, v19PermTick) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        ContextCompat.checkSelfPermission(
                            context,
                            Manifest.permission.ACCESS_BACKGROUND_LOCATION
                        ) == PackageManager.PERMISSION_GRANTED
                    } else {
                        TelemetryCollector.hasLocationPermission(context)
                    }
                }

                Text(
                    "สถานะสิทธิ์: แสดงทับแอป ${if (overlayAllowed) "อนุญาตแล้ว" else "ยังไม่อนุญาต"} · " +
                        "อ่านแจ้งเตือน ${if (notifListenerAllowed) "อนุญาตแล้ว" else "ยังไม่อนุญาต"} · " +
                        "บลูทูธ/ตำแหน่งเบื้องหลัง ${if (bleAllowed && bgLocAllowed) "อนุญาตครบ" else "รอสิทธิ์"}",
                    color = LabColors.TextSecondary,
                    fontSize = 11.sp
                )

                OutlinedButton(
                    onClick = {
                        runCatching {
                            context.startActivity(
                                Intent(
                                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                                    Uri.parse("package:" + context.packageName)
                                ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            )
                        }
                    },
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text("อนุญาตแสดงทับแอป", fontSize = 12.sp)
                }

                OutlinedButton(
                    onClick = {
                        runCatching {
                            context.startActivity(
                                Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
                                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            )
                        }
                    },
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text("อนุญาตอ่านแจ้งเตือน", fontSize = 12.sp)
                }

                OutlinedButton(
                    onClick = {
                        val fineGrantedNow = ContextCompat.checkSelfPermission(
                            context,
                            Manifest.permission.ACCESS_FINE_LOCATION
                        ) == PackageManager.PERMISSION_GRANTED
                        val bleGrantedNow = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                            ContextCompat.checkSelfPermission(
                                context,
                                Manifest.permission.BLUETOOTH_SCAN
                            ) == PackageManager.PERMISSION_GRANTED
                        } else {
                            true
                        }
                        if (fineGrantedNow && bleGrantedNow && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                            bgLocationPermLauncher.launch(arrayOf(Manifest.permission.ACCESS_BACKGROUND_LOCATION))
                        } else {
                            val reqPerms = buildList {
                                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                                    add(Manifest.permission.BLUETOOTH_SCAN)
                                }
                                add(Manifest.permission.ACCESS_FINE_LOCATION)
                                add(Manifest.permission.ACCESS_COARSE_LOCATION)
                            }
                            bleAndFinePermLauncher.launch(reqPerms.toTypedArray())
                        }
                    },
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text("อนุญาต BLE/ตำแหน่งเบื้องหลัง", fontSize = 12.sp)
                }
            }
        }

        Button(
            onClick = {
                vault.targetUrl = targetUrl
                vault.deviceHostname = hostname
                vault.dashboardPassword = dashPassword
                vault.tailscaleAuthKey = tsAuthKey
                vault.biometricEnabled = biometricOn
                vault.bluetoothTrustEnabled = btTrustOn
                vault.trustedBtDevices = trustedBt
                vault.backgroundServiceEnabled = bgServiceOn
                vault.telemetrySyncEnabled = telemetryOn
                vault.drivingModeEnabled = drivingModeOn
                vault.voiceAlertsEnabled = voiceAlertsOn
                vault.healthSyncEnabled = healthOn
                vault.batterySaverMode = batterySaverMode
                vault.directMode = directMode
                vault.startPath = startPath
                vault.defaultCallMode = defaultCallMode
                vault.liveCostAlertThb = (liveCostAlertText.toFloatOrNull() ?: 15f).coerceIn(1f, 500f)
                vault.watchDialEnabled = watchDialOn
                vault.watchDialNumberLite = watchDialLite
                vault.watchDialNumberLive = watchDialLive
                vault.preferBluetoothAudio = preferBtAudio
                vault.phoneBridgeEnabled = phoneBridgeOn
                vault.allowPhotosAccess = allowPhotos
                vault.allowFilesAccess = allowFiles
                vault.allowSmsAccess = allowSms
                vault.allowContactsAccess = allowContacts
                vault.allowCallLogAccess = allowCallLog
                vault.allowCalendarAccess = allowCalendar
                vault.photoAutoIndexEnabled = photoAutoIndex
                vault.photoExcludedBuckets = excludedBuckets
                vault.offlineQueueEnabled = offlineQueueEnabled
                vault.offlineQueueMaxItems = offlineQueueMaxItemsText.toIntOrNull()?.coerceAtLeast(1) ?: 5000
                vault.shareTargetPath = shareTargetPath
                vault.quickTilePath = quickTilePath
                vault.drivingHudEnabled = drivingHudEnabled
                vault.drivingHudAutoShow = drivingHudAutoShow
                vault.drivingHudOpacity = drivingHudOpacity.coerceIn(0.3f, 1.0f)
                vault.geofenceEnabled = geofenceEnabled
                vault.geofenceRadiusM = geofenceRadiusText.toIntOrNull()?.coerceAtLeast(20) ?: 150
                vault.geofenceVoiceEnabled = geofenceVoiceEnabled
                vault.geofenceRefreshHours = geofenceRefreshHoursText.toIntOrNull()?.coerceAtLeast(1) ?: 6
                vault.scaleBleEnabled = scaleBleEnabled
                vault.scaleBleMac = scaleBleMac
                vault.notificationMirrorEnabled = notificationMirrorEnabled
                vault.notificationMirrorPackages = notificationMirrorPackagesText
                    .split(',')
                    .map { it.trim() }
                    .filter { it.isNotEmpty() }
                vault.notificationMirrorRedactOtp = notificationMirrorRedactOtp
                onSaveAndReconnect()
            },
            colors = ButtonDefaults.buttonColors(containerColor = LabColors.Cyan, contentColor = LabColors.Background),
            shape = RoundedCornerShape(14.dp),
            modifier = Modifier
                .fillMaxWidth()
                .height(50.dp)
        ) {
            Icon(Icons.Rounded.Save, contentDescription = null)
            Spacer(modifier = Modifier.width(8.dp))
            Text("บันทึกและเชื่อมต่อใหม่", fontWeight = FontWeight.Bold)
        }

        OutlinedButton(
            onClick = {
                debugText = onGetDebugLogs()
                showLogDialog = true
            },
            shape = RoundedCornerShape(14.dp),
            modifier = Modifier.fillMaxWidth()
        ) {
            Icon(Icons.Rounded.BugReport, contentDescription = null, modifier = Modifier.size(18.dp))
            Spacer(modifier = Modifier.width(8.dp))
            Text("ดู Log การเชื่อมต่อ (Debug)")
        }

        OutlinedButton(
            onClick = onResetTailscale,
            colors = ButtonDefaults.outlinedButtonColors(contentColor = LabColors.Rose),
            shape = RoundedCornerShape(14.dp),
            modifier = Modifier.fillMaxWidth()
        ) {
            Icon(Icons.Rounded.DeleteForever, contentDescription = null, modifier = Modifier.size(18.dp))
            Spacer(modifier = Modifier.width(8.dp))
            Text("ออกจากบัญชี Tailscale ในแอปนี้")
        }
    }

    if (showLogDialog) {
        DebugLogDialog(
            debugText = debugText,
            onDismiss = { showLogDialog = false }
        )
    }
}
