package com.homelab.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.OpenInBrowser
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.VpnKey
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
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
    onOpenAuthUrl: (String) -> Unit,
    onRetry: () -> Unit,
    onOpenSettings: () -> Unit
) {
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
            verticalArrangement = Arrangement.spacedBy(18.dp),
            modifier = Modifier.fillMaxWidth()
        ) {
            if (tunnelState.status == TunnelStatus.NEEDS_LOGIN) {
                Icon(
                    imageVector = Icons.Rounded.VpnKey,
                    contentDescription = null,
                    tint = LabColors.Amber,
                    modifier = Modifier.size(56.dp)
                )
            } else if (tunnelState.status == TunnelStatus.ERROR) {
                Icon(
                    imageVector = Icons.Rounded.Refresh,
                    contentDescription = null,
                    tint = LabColors.Rose,
                    modifier = Modifier.size(56.dp)
                )
            } else {
                CircularProgressIndicator(
                    color = LabColors.Cyan,
                    strokeWidth = 4.dp,
                    modifier = Modifier.size(52.dp)
                )
            }

            Text(
                text = when (tunnelState.status) {
                    TunnelStatus.NEEDS_LOGIN -> "เชื่อมบัญชี Tailscale (ทำครั้งเดียว)"
                    TunnelStatus.ERROR -> "เชื่อมต่อไม่สำเร็จ"
                    TunnelStatus.CONNECTED -> "กำลังเข้าสู่ Homelab..."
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
                    .border(1.dp, LabColors.Border, RoundedCornerShape(14.dp))
            ) {
                Column(
                    modifier = Modifier.padding(14.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Text(
                        text = authStatusText ?: tunnelState.detail,
                        color = LabColors.TextSecondary,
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

            if (tunnelState.status == TunnelStatus.ERROR) {
                Button(
                    onClick = onRetry,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = LabColors.Cyan,
                        contentColor = LabColors.Background
                    ),
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Icon(Icons.Rounded.Refresh, contentDescription = null)
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("ลองเชื่อมต่อใหม่", fontWeight = FontWeight.Bold)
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
        }
    }
}
