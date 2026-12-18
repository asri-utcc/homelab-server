package com.homelab.app.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

object LabColors {
    val Background = Color(0xFF06090E)
    val Surface = Color(0xFF0D1421)
    val SurfaceElevated = Color(0xFF152033)
    val Border = Color(0xFF1E2D45)
    val Cyan = Color(0xFF22D3EE)
    val Emerald = Color(0xFF10B981)
    val Amber = Color(0xFFF59E0B)
    val Rose = Color(0xFFF43F5E)
    val TextPrimary = Color(0xFFE2E8F0)
    val TextSecondary = Color(0xFF94A3B8)
}

private val HomelabDarkScheme = darkColorScheme(
    primary = LabColors.Cyan,
    onPrimary = Color(0xFF04141C),
    secondary = LabColors.Emerald,
    onSecondary = Color(0xFF03170F),
    background = LabColors.Background,
    onBackground = LabColors.TextPrimary,
    surface = LabColors.Surface,
    onSurface = LabColors.TextPrimary,
    surfaceVariant = LabColors.SurfaceElevated,
    onSurfaceVariant = LabColors.TextSecondary,
    outline = LabColors.Border,
    error = LabColors.Rose
)

@Composable
fun HomelabTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = HomelabDarkScheme,
        content = content
    )
}
