package com.homelab.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.BugReport
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.DeleteForever
import androidx.compose.material.icons.rounded.Save
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.homelab.app.core.SecureVault
import com.homelab.app.core.TunnelStatus
import com.homelab.app.core.TunnelUiState

@Composable
fun SettingsScreen(
    vault: SecureVault,
    tunnelState: TunnelUiState,
    biometricAvailable: Boolean,
    onGetDebugLogs: () -> String,
    onSaveAndReconnect: () -> Unit,
    onResetTailscale: () -> Unit,
    onClose: () -> Unit
) {
    var targetUrl by remember { mutableStateOf(vault.targetUrl) }
    var hostname by remember { mutableStateOf(vault.deviceHostname) }
    var dashPassword by remember { mutableStateOf(vault.dashboardPassword) }
    var tsAuthKey by remember { mutableStateOf(vault.tailscaleAuthKey) }
    var biometricOn by remember { mutableStateOf(vault.biometricEnabled) }
    var directMode by remember { mutableStateOf(vault.directMode) }
    var startPath by remember { mutableStateOf(vault.startPath) }
    var showLogDialog by remember { mutableStateOf(false) }
    var debugText by remember { mutableStateOf("") }

    val startOptions = listOf(
        "/" to "Dashboard หน้าหลัก",
        "/lab-browser" to "Chrome Lab",
        "/gemini" to "AI Chat",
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

        // Status Card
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
                if (tunnelState.localProxyUrl.isNotBlank()) {
                    Text(text = "Local Tunnel: ${tunnelState.localProxyUrl}", color = LabColors.TextSecondary, fontSize = 11.sp)
                }
            }
        }

        // Start page selector
        Surface(
            color = LabColors.Surface,
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, LabColors.Border, RoundedCornerShape(16.dp))
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("หน้าเริ่มต้นเมื่อเปิดแอป", color = LabColors.TextPrimary, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                startOptions.forEach { (path, label) ->
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.fillMaxWidth()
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

        // Security & Connection fields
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

                // Quick URL presets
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
                        text = "⚠️ หมายเหตุ: โดเมน .ts.net ในโหมดต่อตรงจะใช้ได้เฉพาะเมื่อเปิดแอป Tailscale ปกติค้างไว้เท่านั้น (หากปิดไว้จะขึ้น connection closed)",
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

        Button(
            onClick = {
                vault.targetUrl = targetUrl
                vault.deviceHostname = hostname
                vault.dashboardPassword = dashPassword
                vault.tailscaleAuthKey = tsAuthKey
                vault.biometricEnabled = biometricOn
                vault.directMode = directMode
                vault.startPath = startPath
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
