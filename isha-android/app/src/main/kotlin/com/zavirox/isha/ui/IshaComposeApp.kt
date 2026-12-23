package com.zavirox.isha.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.GraphicEq
import androidx.compose.material.icons.filled.Book
import androidx.compose.material.icons.filled.Chat
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.MicOff
import androidx.compose.material.icons.filled.PhoneDisabled
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DrawerValue
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalDrawerSheet
import androidx.compose.material3.ModalNavigationDrawer
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.rememberDrawerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.zavirox.isha.actions.DeviceStatusSnapshot
import com.zavirox.isha.audio.IshaAudioRoute
import com.zavirox.isha.memory.IshaMemoryEntry
import com.zavirox.isha.personality.IshaLanguage
import com.zavirox.isha.personality.IshaSpeakingStyle
import kotlinx.coroutines.launch

enum class IshaNavScreen(val label: String) {
    HOME("Home"),
    VOICE("Voice"),
    CHAT("Text Chat"),
    HISTORY("History"),
    MEMORY("Memory"),
    VOICE_STUDIO("Voice Studio"),
    CONTROLS("Device Controls"),
    BRIEFING("Daily Briefing"),
    AUTOMATION("Automation"),
    SETTINGS("Settings"),
    PRIVACY("Privacy"),
    DIAGNOSTICS("Diagnostics")
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun IshaComposeApp(
    orbState: IshaOrbState,
    audioLevel: Float,
    isLiveActive: Boolean,
    isMuted: Boolean,
    statusText: String,
    userSubtitle: String,
    assistantSubtitle: String,
    language: IshaLanguage,
    style: IshaSpeakingStyle,
    audioRoute: IshaAudioRoute,
    hasApiKey: Boolean,
    wakeWordEnabled: Boolean,
    incognito: Boolean,
    latencyMs: Long?,
    memories: List<IshaMemoryEntry>,
    deviceStatus: DeviceStatusSnapshot,
    onToggleLive: () -> Unit,
    onToggleMute: () -> Unit,
    onEndSession: () -> Unit,
    onSelectLanguage: (IshaLanguage) -> Unit,
    onSelectStyle: (IshaSpeakingStyle) -> Unit,
    onSelectAudioRoute: (IshaAudioRoute) -> Unit,
    onSaveApiKey: (String) -> Unit,
    onToggleWakeWord: (Boolean) -> Unit,
    onToggleIncognito: (Boolean) -> Unit,
    onAddMemory: (String, String) -> Unit,
    onDeleteMemory: (String) -> Unit,
    onOpenApp: (String) -> Unit,
    onToggleFlashlight: () -> Unit,
    onSetTimer: (String, Int) -> Unit,
    onPrepareCall: (String) -> Unit,
    onWipeAll: () -> Unit
) {
    var activeScreen by remember { mutableStateOf(IshaNavScreen.HOME) }
    val drawerState = rememberDrawerState(DrawerValue.Closed)
    val scope = rememberCoroutineScope()

    ModalNavigationDrawer(
        drawerState = drawerState,
        drawerContent = {
            ModalDrawerSheet(drawerContainerColor = IshaSurface) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Text("ISHA AI", fontSize = 22.sp, fontWeight = FontWeight.SemiBold, color = Color.White)
                    Text("ZAVIROX · v1.0.0", fontSize = 12.sp, color = IshaTextMuted)
                    Spacer(Modifier.height(14.dp))
                    LazyColumn(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        items(IshaNavScreen.entries) { screen ->
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(if (activeScreen == screen) IshaViolet.copy(alpha = 0.28f) else Color.Transparent)
                                    .clickable {
                                        activeScreen = screen
                                        scope.launch { drawerState.close() }
                                    }
                                    .padding(horizontal = 14.dp, vertical = 12.dp)
                            ) {
                                Text(
                                    screen.label,
                                    color = if (activeScreen == screen) Color.White else IshaTextMuted,
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.Medium
                                )
                            }
                        }
                    }
                }
            }
        }
    ) {
        Scaffold(
            containerColor = IshaAmoledBlack,
            topBar = {
                TopAppBar(
                    colors = TopAppBarDefaults.topAppBarColors(containerColor = IshaAmoledBlack),
                    title = {
                        Text(
                            if (activeScreen == IshaNavScreen.HOME) "ISHA AI" else activeScreen.label,
                            color = Color.White,
                            fontSize = 19.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                    },
                    actions = {
                        IconButton(onClick = { scope.launch { drawerState.open() } }) {
                            Icon(Icons.Default.Menu, contentDescription = "All screens", tint = IshaLavender)
                        }
                    }
                )
            },
            bottomBar = {
                NavigationBar(containerColor = Color(0xFF07070D)) {
                    listOf(
                        Triple(IshaNavScreen.HOME, "Home", Icons.Default.Home),
                        Triple(IshaNavScreen.VOICE, "Voice", Icons.Default.GraphicEq),
                        Triple(IshaNavScreen.CHAT, "Chat", Icons.Default.Chat),
                        Triple(IshaNavScreen.MEMORY, "Memory", Icons.Default.Book)
                    ).forEach { (screen, label, icon) ->
                        NavigationBarItem(
                            selected = activeScreen == screen,
                            onClick = { activeScreen = screen },
                            icon = { Icon(icon, contentDescription = label) },
                            label = { Text(label, fontSize = 11.sp) }
                        )
                    }
                }
            }
        ) { padding ->
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(padding)
                    .padding(horizontal = 18.dp, vertical = 10.dp)
            ) {
                when (activeScreen) {
                    IshaNavScreen.HOME, IshaNavScreen.VOICE -> {
                        Column(
                            modifier = Modifier.fillMaxSize(),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.Center
                        ) {
                            Text(
                                text = "Hey Surya",
                                color = IshaTextMuted,
                                fontSize = 14.sp
                            )
                            Text(
                                text = orbState.name,
                                color = IshaLavender,
                                fontSize = 12.sp,
                                letterSpacing = 2.sp
                            )
                            IshaOrbView(
                                state = orbState,
                                audioLevel = audioLevel,
                                modifier = Modifier.size(270.dp),
                                onClick = onToggleLive
                            )
                            Text(
                                text = statusText,
                                color = IshaTextPrimary,
                                fontSize = 15.sp
                            )
                            if (userSubtitle.isNotBlank()) {
                                Spacer(Modifier.height(8.dp))
                                Text("You: $userSubtitle", color = IshaCyan, fontSize = 13.sp)
                            }
                            if (assistantSubtitle.isNotBlank()) {
                                Spacer(Modifier.height(4.dp))
                                Text("ISHA: $assistantSubtitle", color = IshaLavender, fontSize = 14.sp)
                            }
                            Spacer(Modifier.height(22.dp))
                            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                Button(
                                    onClick = onToggleLive,
                                    colors = ButtonDefaults.buttonColors(containerColor = IshaViolet)
                                ) {
                                    Icon(Icons.Default.Mic, contentDescription = null)
                                    Text(if (isLiveActive) " Listening" else " Start Voice")
                                }
                                if (isLiveActive) {
                                    Button(
                                        onClick = onToggleMute,
                                        colors = ButtonDefaults.buttonColors(containerColor = IshaSurface)
                                    ) {
                                        Icon(if (isMuted) Icons.Default.MicOff else Icons.Default.Mic, contentDescription = "Mute")
                                    }
                                    Button(
                                        onClick = onEndSession,
                                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF7F1D1D))
                                    ) {
                                        Icon(Icons.Default.PhoneDisabled, contentDescription = "End")
                                    }
                                }
                            }
                            if (latencyMs != null) {
                                Spacer(Modifier.height(10.dp))
                                Text("First audio latency: ${latencyMs} ms", color = IshaTextMuted, fontSize = 12.sp)
                            }
                        }
                    }

                    IshaNavScreen.MEMORY -> {
                        var k by remember { mutableStateOf("") }
                        var v by remember { mutableStateOf("") }
                        Text("Encrypted Memory (Android Keystore AES-256-GCM)", color = IshaLavender, fontSize = 12.sp)
                        Spacer(Modifier.height(8.dp))
                        OutlinedTextField(value = k, onValueChange = { k = it }, label = { Text("Key") }, modifier = Modifier.fillMaxWidth())
                        Spacer(Modifier.height(6.dp))
                        OutlinedTextField(value = v, onValueChange = { v = it }, label = { Text("Detail") }, modifier = Modifier.fillMaxWidth())
                        Spacer(Modifier.height(8.dp))
                        Button(onClick = { if (k.isNotBlank() && v.isNotBlank()) { onAddMemory(k, v); k = ""; v = "" } }) {
                            Text("Save Memory")
                        }
                        Spacer(Modifier.height(12.dp))
                        LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            items(memories, key = { it.id }) { m ->
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(14.dp))
                                        .background(IshaSurface)
                                        .border(1.dp, IshaBorder, RoundedCornerShape(14.dp))
                                        .padding(12.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(m.key, color = IshaLavender, fontSize = 12.sp)
                                        Text(m.value, color = Color.White, fontSize = 14.sp)
                                    }
                                    Text(
                                        "Delete",
                                        color = IshaPink,
                                        fontSize = 12.sp,
                                        modifier = Modifier.clickable { onDeleteMemory(m.id) }.padding(8.dp)
                                    )
                                }
                            }
                        }
                    }

                    IshaNavScreen.VOICE_STUDIO -> {
                        Text("Language (auto-switches live)", color = IshaLavender, fontSize = 13.sp)
                        Spacer(Modifier.height(6.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            IshaLanguage.entries.forEach { lang ->
                                Button(
                                    onClick = { onSelectLanguage(lang) },
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = if (language == lang) IshaViolet else IshaSurface
                                    )
                                ) { Text(lang.label, fontSize = 12.sp) }
                            }
                        }
                        Spacer(Modifier.height(16.dp))
                        Text("Speaking Style", color = IshaLavender, fontSize = 13.sp)
                        Spacer(Modifier.height(6.dp))
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            IshaSpeakingStyle.entries.forEach { s ->
                                Button(
                                    onClick = { onSelectStyle(s) },
                                    modifier = Modifier.fillMaxWidth(),
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = if (style == s) IshaViolet else IshaSurface
                                    )
                                ) { Text(s.label) }
                            }
                        }
                        Spacer(Modifier.height(16.dp))
                        Text("Audio Output Route", color = IshaLavender, fontSize = 13.sp)
                        Spacer(Modifier.height(6.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            IshaAudioRoute.entries.forEach { route ->
                                Button(
                                    onClick = { onSelectAudioRoute(route) },
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = if (audioRoute == route) IshaCyan.copy(alpha = 0.35f) else IshaSurface
                                    )
                                ) { Text(route.name.take(5), fontSize = 11.sp) }
                            }
                        }
                    }

                    IshaNavScreen.CONTROLS -> {
                        var dial by remember { mutableStateOf("") }
                        Text("Battery: ${deviceStatus.batteryPercent}% ${if (deviceStatus.charging) "(Charging)" else ""} · ${deviceStatus.networkType}", color = IshaLavender, fontSize = 13.sp)
                        Spacer(Modifier.height(12.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(onClick = { onOpenApp("com.google.android.youtube") }) { Text("YouTube") }
                            Button(onClick = { onOpenApp("com.spotify.music") }) { Text("Spotify") }
                            Button(onClick = onToggleFlashlight) { Text("Torch") }
                        }
                        Spacer(Modifier.height(10.dp))
                        Button(onClick = { onSetTimer("Study Mode", 1500) }) { Text("Start 25 min Study Timer") }
                        Spacer(Modifier.height(12.dp))
                        OutlinedTextField(value = dial, onValueChange = { dial = it }, label = { Text("Phone number (confirmation via dialer)") }, modifier = Modifier.fillMaxWidth())
                        Spacer(Modifier.height(6.dp))
                        Button(onClick = { if (dial.isNotBlank()) onPrepareCall(dial) }) { Text("Open Dialer") }
                    }

                    IshaNavScreen.SETTINGS -> {
                        var keyInput by remember { mutableStateOf("") }
                        Text(
                            if (hasApiKey) "Gemini API key stored securely in Android Keystore." else "No API key stored yet. Enter your key below to save it inside Android Keystore.",
                            color = if (hasApiKey) IshaCyan else IshaPink,
                            fontSize = 13.sp
                        )
                        Spacer(Modifier.height(8.dp))
                        OutlinedTextField(
                            value = keyInput,
                            onValueChange = { keyInput = it },
                            label = { Text("Gemini API Key (Keystore encrypted)") },
                            modifier = Modifier.fillMaxWidth()
                        )
                        Spacer(Modifier.height(8.dp))
                        Button(onClick = { if (keyInput.isNotBlank()) { onSaveApiKey(keyInput); keyInput = "" } }) {
                            Text("Save Key to Keystore")
                        }
                        Spacer(Modifier.height(16.dp))
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("Hey Isha Wake Word Service", color = Color.White)
                            Switch(checked = wakeWordEnabled, onCheckedChange = onToggleWakeWord)
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("Incognito Mode", color = Color.White)
                            Switch(checked = incognito, onCheckedChange = onToggleIncognito)
                        }
                    }

                    IshaNavScreen.PRIVACY -> {
                        Text("All personal memories and API credentials are encrypted using Android Keystore AES-256-GCM. No data is hardcoded in source code.", color = IshaTextMuted, fontSize = 14.sp)
                        Spacer(Modifier.height(16.dp))
                        Button(
                            onClick = onWipeAll,
                            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF7F1D1D))
                        ) { Text("Wipe All Local Data") }
                    }

                    else -> {
                        Text(
                            "${activeScreen.label} module is ready for integration with the shared ISHA backend proxy or Gemini API in Android Studio.",
                            color = IshaTextMuted,
                            fontSize = 14.sp
                        )
                        Spacer(Modifier.height(12.dp))
                        Text("See isha-android/docs/SETUP_AND_BUILD.md for full Android Studio build & Vivo device instructions.", color = IshaLavender, fontSize = 13.sp)
                    }
                }
            }
        }
    }
}
