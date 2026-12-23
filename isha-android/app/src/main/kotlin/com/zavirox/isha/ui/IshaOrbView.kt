package com.zavirox.isha.ui

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import kotlin.math.cos
import kotlin.math.sin

enum class IshaOrbState {
    IDLE, LISTENING, THINKING, SPEAKING, INTERRUPTED, OFFLINE
}

@Composable
fun IshaOrbView(
    state: IshaOrbState,
    audioLevel: Float,
    modifier: Modifier = Modifier,
    onClick: () -> Unit
) {
    val transition = rememberInfiniteTransition(label = "isha_orb")
    val phase by transition.animateFloat(
        initialValue = 0f,
        targetValue = (Math.PI * 2).toFloat(),
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = if (state == IshaOrbState.THINKING) 2200 else 5200, easing = LinearEasing),
            repeatMode = RepeatMode.Restart
        ),
        label = "phase"
    )

    val (coreColor, rimColor, glowColor) = when (state) {
        IshaOrbState.LISTENING -> Triple(Color(0xFF4C1D95), IshaCyan, IshaLavender)
        IshaOrbState.SPEAKING -> Triple(Color(0xFF6D28D9), IshaPink, IshaViolet)
        IshaOrbState.THINKING -> Triple(Color(0xFF3B0764), IshaLavender, IshaViolet)
        IshaOrbState.INTERRUPTED -> Triple(Color(0xFF831843), IshaPink, Color(0xFFFB7185))
        IshaOrbState.OFFLINE -> Triple(Color(0xFF1F2430), Color(0xFF64748B), Color(0xFF334155))
        IshaOrbState.IDLE -> Triple(Color(0xFF2E1065), IshaLavender, IshaViolet)
    }

    Canvas(
        modifier = modifier.clickable(
            indication = null,
            interactionSource = remember { MutableInteractionSource() },
            onClick = onClick
        )
    ) {
        val cx = size.width / 2f
        val cy = size.height / 2f
        val baseR = size.minDimension * 0.30f
        val energy = audioLevel.coerceIn(0f, 1f)
        val pulse = 1f + sin(phase) * 0.045f + energy * 0.16f
        val r = baseR * pulse

        // Outer volumetric glow
        drawCircle(
            brush = Brush.radialGradient(
                colors = listOf(glowColor.copy(alpha = 0.42f + energy * 0.25f), Color.Transparent),
                center = Offset(cx, cy),
                radius = r * 1.95f
            ),
            radius = r * 1.95f,
            center = Offset(cx, cy)
        )

        // Core sphere
        drawCircle(
            brush = Brush.radialGradient(
                colors = listOf(rimColor.copy(alpha = 0.92f), coreColor, Color(0xFF0A0614)),
                center = Offset(cx - r * 0.25f, cy - r * 0.28f),
                radius = r * 1.15f
            ),
            radius = r,
            center = Offset(cx, cy)
        )

        // Orbital filament rings
        drawCircle(
            color = rimColor.copy(alpha = 0.45f),
            radius = r * (1.20f + sin(phase * 2f) * 0.03f + energy * 0.08f),
            center = Offset(cx, cy),
            style = Stroke(width = 2.4f)
        )
        drawCircle(
            color = IshaCyan.copy(alpha = 0.26f),
            radius = r * (1.42f + cos(phase) * 0.04f),
            center = Offset(cx, cy),
            style = Stroke(width = 1.5f)
        )

        // Specular highlight
        drawCircle(
            brush = Brush.radialGradient(
                colors = listOf(Color.White.copy(alpha = 0.55f), Color.Transparent),
                center = Offset(cx - r * 0.30f, cy - r * 0.32f),
                radius = r * 0.42f
            ),
            radius = r * 0.42f,
            center = Offset(cx - r * 0.30f, cy - r * 0.32f)
        )
    }
}
