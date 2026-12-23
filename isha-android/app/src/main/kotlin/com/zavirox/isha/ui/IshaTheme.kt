package com.zavirox.isha.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

val IshaAmoledBlack = Color(0xFF050508)
val IshaSurface = Color(0xFF0E0D17)
val IshaBorder = Color(0x1AC4B5FD)
val IshaLavender = Color(0xFFC4B5FD)
val IshaViolet = Color(0xFF7C3AED)
val IshaPink = Color(0xFFF472B6)
val IshaCyan = Color(0xFF67E8F9)
val IshaTextPrimary = Color(0xFFF4F3FA)
val IshaTextMuted = Color(0xFF938EAE)

private val IshaDarkScheme = darkColorScheme(
    primary = IshaViolet,
    secondary = IshaPink,
    tertiary = IshaCyan,
    background = IshaAmoledBlack,
    surface = IshaSurface,
    onPrimary = Color.White,
    onBackground = IshaTextPrimary,
    onSurface = IshaTextPrimary,
    onSurfaceVariant = IshaTextMuted
)

@Composable
fun IshaTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = IshaDarkScheme,
        content = content
    )
}
