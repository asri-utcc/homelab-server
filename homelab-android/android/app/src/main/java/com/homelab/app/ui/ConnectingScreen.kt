package com.homelab.app.ui

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.BugReport
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.OpenInBrowser
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.VpnKey
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.homelab.app.core.TunnelStatus
import com.homelab.app.core.TunnelUiState

@Composable
fun ConnectingScreen(
    tunnelState: TunnelUiState,
    authStatusText: String?,
    authErrorText: String?,
    authServerReachable: Boolean,
    isDirectMode: Boolean,
    onGetDebugLogs: () -> String,
    onOpenAuthUrl: (String) -> Unit,
    onSwitchToEmbeddedTailscale: () -> Unit,
    onOpenWebAnyway: () -> Unit,
    onRetry: () -> Unit,
    onOpenSettings: () -> Unit
) {
    var showLogDialog by remember { mutableStateOf(false) }
    var debugText by remember { mutableStateOf("") }

    val hasError = tunnelState.status == TunnelStatus.ERROR || !authErrorText.isNullOrBlank()

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(LabColors.Background)
            .statusBarsPadding()
            .navigationBarsPadding()
            .padding(24.dp),
        contentAlignment = Alignment.Center
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(14.dp),
            modifier = Modifier.fillMaxWidth()
        ) {
            when {
                tunnelState.status == TunnelStatus.NEEDS_LOGIN -> {
                    Icon(
                        imageVector = Icons.Rounded.VpnKey,
                        contentDescription = null,
                        tint = LabColors.Amber,
                        modifier = Modifier.size(56.dp)
                    )
                }
                hasError -> {
                    Icon(
                        imageVector = Icons.Rounded.ErrorOutline,
                        contentDescription = null,
                        tint = LabColors.Rose,
                        modifier = Modifier.size(56.dp)
                    )
                }
                else -> {
                    CircularProgressIndicator(
                        color = LabColors.Cyan,
                        strokeWidth = 4.dp,
                        modifier = Modifier.size(52.dp)
                    )
                }
            }

            Text(
                text = when {
                    tunnelState.status == TunnelStatus.NEEDS_LOGIN -> "เชื่อมบัญชี Tailscale (ทำครั้งเดียว)"
                    hasError -> "เชื่อมต่อไม่สำเร็จ"
                    tunnelState.status == TunnelStatus.CONNECTED -> "กำลังเข้าสู่ Homelab..."
                    else -> "กำลังเชื่อมท่อ Tailscale เข้าบ้าน..."
                },
                color = LabColors.TextPrimary,
                fontSize = 20.sp,
                fontWeight = FontWeight.Bold,
                textAlign = TextAlign.Center
            )

            Surface(
                color = LabColors.Surface,
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .border(
                        1.dp,
                        if (hasError) LabColors.Rose.copy(alpha = 0.5f) else LabColors.Border,
                        RoundedCornerShape(14.dp)
                    )
            ) {
                Column(
                    modifier = Modifier.padding(14.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Text(
                        text = authErrorText ?: authStatusText ?: tunnelState.detail,
                        color = if (hasError) LabColors.Rose else LabColors.TextSecondary,
                        fontSize = 13.sp,
                        textAlign = TextAlign.Center
                    )
                    if (tunnelState.tailscaleIp.isNotBlank()) {
                        Text(
                            text = "Tailscale IP: ${tunnelState.tailscaleIp}",
                            color = LabColors.Emerald,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                }
            }

            if (tunnelState.status == TunnelStatus.NEEDS_LOGIN && tunnelState.authUrl.isNotBlank()) {
                Button(
                    onClick = { onOpenAuthUrl(tunnelState.authUrl) },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = LabColors.Amber,
                        contentColor = LabColors.Background
                    ),
                    shape = RoundedCornerShape(16.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(54.dp)
                ) {
                    Icon(Icons.Rounded.OpenInBrowser, contentDescription = null)
                    Spacer(modifier = Modifier.width(10.dp))
                    Text(
                        text = "กดเพื่อยืนยันบัญชี Tailscale",
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Bold
                    )
                }
                Text(
                    text = "เมื่อกด Connect ในหน้าเว็บเสร็จแล้ว กลับมาที่แอปนี้ ระบบจะเข้าหน้า Homelab ให้อัตโนมัติ",
                    color = LabColors.TextSecondary,
                    fontSize = 12.sp,
                    textAlign = TextAlign.Center
                )
            }

            if (hasError) {
                if (isDirectMode) {
                    Button(
                        onClick = onSwitchToEmbeddedTailscale,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = LabColors.Emerald,
                            contentColor = LabColors.Background
                        ),
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(48.dp)
                    ) {
                        Text("สลับใช้ Tailscale ในตัวแอป (แนะนำ)", fontWeight = FontWeight.Bold)
                    }
                }

                Button(
                    onClick = onRetry,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = LabColors.Cyan,
                        contentColor = LabColors.Background
                    ),
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                ) {
                    Icon(Icons.Rounded.Refresh, contentDescription = null)
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("ลองเชื่อมต่อใหม่", fontWeight = FontWeight.Bold)
                }

                if (authServerReachable) {
                    OutlinedButton(
                        onClick = onOpenWebAnyway,
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text("เปิดหน้าล็อกอินในเว็บเลย")
                    }
                }
            }

            OutlinedButton(
                onClick = onOpenSettings,
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Icon(Icons.Rounded.Settings, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(modifier = Modifier.width(8.dp))
                Text("ตั้งค่าการเชื่อมต่อ")
            }

            TextButton(
                onClick = {
                    debugText = onGetDebugLogs()
                    showLogDialog = true
                }
            ) {
                Icon(Icons.Rounded.BugReport, contentDescription = null, modifier = Modifier.size(16.dp), tint = LabColors.TextSecondary)
                Spacer(modifier = Modifier.width(6.dp))
                Text("ดู Log การเชื่อมต่อ", color = LabColors.TextSecondary, fontSize = 12.sp)
            }
        }
    }

    if (showLogDialog) {
        DebugLogDialog(
            debugText = debugText,
            onDismiss = { showLogDialog = false }
        )
    }
}

@Composable
fun DebugLogDialog(
    debugText: String,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = LabColors.Surface,
        title = {
            Text("Diagnostic Logs", color = LabColors.TextPrimary, fontSize = 16.sp, fontWeight = FontWeight.Bold)
        },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 360.dp)
                    .verticalScroll(rememberScrollState())
                    .background(LabColors.Background, RoundedCornerShape(8.dp))
                    .padding(10.dp)
            ) {
                Text(
                    text = debugText,
                    color = LabColors.TextSecondary,
                    fontSize = 10.sp,
                    fontFamily = FontFamily.Monospace
                )
            }
        },
        confirmButton = {
            TextButton(
                onClick = {
                    clipboard.setText(AnnotatedString(debugText))
                    Toast.makeText(context, "คัดลอก Log แล้ว", Toast.LENGTH_SHORT).show()
                }
            ) {
                Icon(Icons.Rounded.ContentCopy, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.width(4.dp))
                Text("คัดลอก", color = LabColors.Cyan)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("ปิด", color = LabColors.TextSecondary)
            }
        }
    )
}
