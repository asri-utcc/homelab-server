package com.homelab.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Fingerprint
import androidx.compose.material.icons.rounded.Key
import androidx.compose.material.icons.rounded.RocketLaunch
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.homelab.app.core.SecureVault

@Composable
fun SetupScreen(
    vault: SecureVault,
    biometricAvailable: Boolean,
    onFinishSetup: () -> Unit
) {
    var targetUrl by remember { mutableStateOf(vault.targetUrl) }
    var hostname by remember { mutableStateOf(vault.deviceHostname) }
    var dashPassword by remember { mutableStateOf(vault.dashboardPassword) }
    var tsAuthKey by remember { mutableStateOf(vault.tailscaleAuthKey) }
    var biometricOn by remember { mutableStateOf(vault.biometricEnabled && biometricAvailable) }
    var showDashPw by remember { mutableStateOf(false) }
    var showAdvanced by remember { mutableStateOf(false) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(LabColors.Background)
            .statusBarsPadding()
            .navigationBarsPadding()
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        Spacer(modifier = Modifier.height(8.dp))

        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(
                imageVector = Icons.Rounded.Shield,
                contentDescription = null,
                tint = LabColors.Cyan,
                modifier = Modifier.size(34.dp)
            )
            Spacer(modifier = Modifier.width(12.dp))
            Column {
                Text(
                    text = "ตั้งค่า Homelab ครั้งแรก",
                    color = LabColors.TextPrimary,
                    fontSize = 22.sp,
                    fontWeight = FontWeight.Bold
                )
                Text(
                    text = "ทำครั้งเดียว ครั้งต่อไปสแกนนิ้วเข้าบ้านได้เลย",
                    color = LabColors.TextSecondary,
                    fontSize = 13.sp
                )
            }
        }

        // Card 1: Dashboard Auto-Login Password
        Surface(
            color = LabColors.Surface,
            shape = RoundedCornerShape(18.dp),
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, LabColors.Border, RoundedCornerShape(18.dp))
        ) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Rounded.Key, contentDescription = null, tint = LabColors.Emerald)
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        text = "รหัสผ่านเข้า Homelab Dashboard",
                        color = LabColors.TextPrimary,
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 15.sp
                    )
                }
                Text(
                    text = "เก็บแบบเข้ารหัสในชิปมือถือ เพื่อให้แอป Auto-Login หลังสแกนนิ้ว (เว้นว่างได้หากต้องการกรอกเอง)",
                    color = LabColors.TextSecondary,
                    fontSize = 12.sp
                )
                OutlinedTextField(
                    value = dashPassword,
                    onValueChange = { dashPassword = it },
                    label = { Text("Access Key / รหัสผ่าน Dashboard") },
                    singleLine = true,
                    visualTransformation = if (showDashPw) VisualTransformation.None else PasswordVisualTransformation(),
                    trailingIcon = {
                        IconButton(onClick = { showDashPw = !showDashPw }) {
                            Icon(
                                if (showDashPw) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility,
                                contentDescription = "Toggle password"
                            )
                        }
                    },
                    modifier = Modifier.fillMaxWidth()
                )
            }
        }

        // Card 2: Biometric toggle
        Surface(
            color = LabColors.Surface,
            shape = RoundedCornerShape(18.dp),
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, LabColors.Border, RoundedCornerShape(18.dp))
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(16.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.weight(1f)
                ) {
                    Icon(Icons.Rounded.Fingerprint, contentDescription = null, tint = LabColors.Cyan)
                    Spacer(modifier = Modifier.width(12.dp))
                    Column {
                        Text(
                            text = "สแกนนิ้ว / ใบหน้าตอนเปิดแอป",
                            color = LabColors.TextPrimary,
                            fontWeight = FontWeight.SemiBold,
                            fontSize = 15.sp
                        )
                        Text(
                            text = if (biometricAvailable) {
                                "ปลดล็อกเร็วและปลอดภัยเหมือนแอปธนาคาร"
                            } else {
                                "เครื่องนี้ยังไม่ได้ตั้งค่าล็อกหน้าจอ/ลายนิ้วมือ"
                            },
                            color = LabColors.TextSecondary,
                            fontSize = 12.sp
                        )
                    }
                }
                Switch(
                    checked = biometricOn,
                    onCheckedChange = { biometricOn = it },
                    enabled = biometricAvailable
                )
            }
        }

        // Card 3: Tailscale info & Advanced options
        Surface(
            color = LabColors.Surface,
            shape = RoundedCornerShape(18.dp),
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, LabColors.Border, RoundedCornerShape(18.dp))
        ) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Text(
                    text = "ระบบ Tailscale ฝังในตัวแอป",
                    color = LabColors.TextPrimary,
                    fontWeight = FontWeight.SemiBold,
                    fontSize = 15.sp
                )
                Text(
                    text = "ไม่ต้องเปิดแอป Tailscale แยก! พอกดปุ่มด้านล่าง แอปจะให้กดยืนยันบัญชี Tailscale 1 ครั้ง แล้วจำไว้ตลอดไป",
                    color = LabColors.TextSecondary,
                    fontSize = 12.sp
                )

                TextButton(
                    onClick = { showAdvanced = !showAdvanced },
                    contentPadding = PaddingValues(0.dp)
                ) {
                    Text(
                        text = if (showAdvanced) "ซ่อนตั้งค่าขั้นสูง ▲" else "ตั้งค่าขั้นสูง (URL / Auth Key) ▼",
                        color = LabColors.Cyan,
                        fontSize = 13.sp
                    )
                }

                if (showAdvanced) {
                    OutlinedTextField(
                        value = targetUrl,
                        onValueChange = { targetUrl = it },
                        label = { Text("Homelab Tailnet URL") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = hostname,
                        onValueChange = { hostname = it },
                        label = { Text("ชื่อเครื่องบน Tailscale") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = tsAuthKey,
                        onValueChange = { tsAuthKey = it },
                        label = { Text("Tailscale Auth Key (ไม่บังคับ)") },
                        placeholder = { Text("tskey-auth-...") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(6.dp))

        Button(
            onClick = {
                vault.targetUrl = targetUrl
                vault.deviceHostname = hostname
                vault.dashboardPassword = dashPassword
                vault.tailscaleAuthKey = tsAuthKey
                vault.biometricEnabled = biometricOn
                vault.setupCompleted = true
                onFinishSetup()
            },
            colors = ButtonDefaults.buttonColors(
                containerColor = LabColors.Cyan,
                contentColor = LabColors.Background
            ),
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier
                .fillMaxWidth()
                .height(54.dp)
        ) {
            Icon(Icons.Rounded.RocketLaunch, contentDescription = null)
            Spacer(modifier = Modifier.width(10.dp))
            Text(
                text = "เริ่มเชื่อมต่อ Homelab ทันที",
                fontSize = 16.sp,
                fontWeight = FontWeight.Bold
            )
        }
    }
}
