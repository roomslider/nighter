package `in`.nighters.shared

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.core.app.NotificationManagerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.launch

private val NightersBlack = Color(0xFF080808)
private val NightersOrange = Color(0xFFFC8F1A)
private val NightersRed = Color(0xFFD62400)
private val NightersCoral = Color(0xFFF35D3B)
private val NightersWhite = Color(0xFFFFFFFF)

@Composable
fun NightersStaffApp(role: StaffRole) {
    MaterialTheme(
        colorScheme = darkColorScheme(
            primary = NightersOrange,
            secondary = NightersCoral,
            background = NightersBlack,
            surface = Color(0xFF171717),
            onPrimary = NightersBlack,
            onBackground = NightersWhite,
            onSurface = NightersWhite,
            error = NightersRed
        )
    ) {
        Surface(modifier = Modifier.fillMaxSize(), color = NightersBlack) {
            val context = LocalContext.current
            val repository = remember { AuthRepository(context.applicationContext) }
            var session by remember { mutableStateOf<StaffSession?>(null) }
            var restoring by remember { mutableStateOf(true) }

            LaunchedEffect(role) {
                session = repository.restore(role)
                restoring = false
            }

            when {
                restoring -> LoadingScreen()
                session == null -> LoginScreen(role, repository) { session = it }
                else -> PermissionGate(role, repository) { session = null }
            }
        }
    }
}

@Composable
private fun LoadingScreen() {
    Column(
        modifier = Modifier.fillMaxSize().background(NightersBlack),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        Text("NIGHTERS", color = NightersOrange, style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Black)
        Text("Loading secure staff session…", color = NightersWhite)
    }
}

@Composable
private fun LoginScreen(
    role: StaffRole,
    repository: AuthRepository,
    onSignedIn: (StaffSession) -> Unit
) {
    var phoneInput by remember { mutableStateOf("") }
    var otp by remember { mutableStateOf("") }
    var sentPhone by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    val scope = rememberCoroutineScope()
    val normalizedPhone = remember(phoneInput) {
        val digits = phoneInput.filter(Char::isDigit).let {
            if (it.length == 12 && it.startsWith("91")) it.drop(2) else it
        }
        if (digits.matches(Regex("[6-9][0-9]{9}"))) "+91$digits" else ""
    }

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
        verticalArrangement = Arrangement.Center
    ) {
        Text("NIGHTERS", color = NightersOrange, style = MaterialTheme.typography.headlineLarge, fontWeight = FontWeight.Black)
        Text("${role.label} partner app", color = NightersWhite, style = MaterialTheme.typography.titleLarge)
        Spacer(Modifier.height(8.dp))
        Text("Sign in with the phone number registered for your staff account.", color = Color.LightGray)
        Spacer(Modifier.height(28.dp))

        if (sentPhone == null) {
            OutlinedTextField(
                value = phoneInput,
                onValueChange = { phoneInput = it.filter(Char::isDigit).takeLast(12) },
                label = { Text("Mobile number") },
                prefix = { Text("+91 ") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(Modifier.height(12.dp))
            Button(
                onClick = {
                    busy = true
                    message = ""
                    scope.launch {
                        runCatching { repository.sendOtp(normalizedPhone) }
                            .onSuccess { sentPhone = normalizedPhone; message = "Code sent by SMS." }
                            .onFailure { message = it.message ?: "Could not send code." }
                        busy = false
                    }
                },
                enabled = !busy && normalizedPhone.isNotEmpty(),
                modifier = Modifier.fillMaxWidth(),
                colors = ButtonDefaults.buttonColors(containerColor = NightersOrange)
            ) {
                Text(if (busy) "Sending…" else "Send sign-in code")
            }
        } else {
            Text("Enter the six-digit code sent to $sentPhone", color = Color.LightGray)
            Spacer(Modifier.height(12.dp))
            OutlinedTextField(
                value = otp,
                onValueChange = { otp = it.filter(Char::isDigit).take(6) },
                label = { Text("SMS code") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(Modifier.height(12.dp))
            Button(
                onClick = {
                    busy = true
                    message = ""
                    scope.launch {
                        runCatching { repository.verifyOtp(sentPhone!!, otp, role) }
                            .onSuccess(onSignedIn)
                            .onFailure { message = it.message ?: "Could not verify the code." }
                        busy = false
                    }
                },
                enabled = !busy && otp.length == 6,
                modifier = Modifier.fillMaxWidth(),
                colors = ButtonDefaults.buttonColors(containerColor = NightersOrange)
            ) {
                Text(if (busy) "Verifying…" else "Verify and continue")
            }
            Button(
                onClick = { sentPhone = null; otp = ""; message = "" },
                enabled = !busy,
                modifier = Modifier.fillMaxWidth(),
                colors = ButtonDefaults.textButtonColors(contentColor = NightersCoral)
            ) {
                Text("Change phone number")
            }
        }
        if (message.isNotBlank()) {
            Spacer(Modifier.height(12.dp))
            Text(message, color = if (message.startsWith("Code sent")) NightersOrange else NightersCoral)
        }
    }
}

private data class PermissionItem(
    val title: String,
    val description: String,
    val isGranted: (Activity) -> Boolean,
    val openSettings: (Activity) -> Unit
)

@Composable
private fun PermissionGate(
    role: StaffRole,
    repository: AuthRepository,
    onSignedOut: () -> Unit
) {
    val context = LocalContext.current
    val activity = context as? Activity
    val lifecycleOwner = LocalLifecycleOwner.current
    var refresh by remember { mutableStateOf(0) }
    val notificationPermission = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { refresh++ }

    val permissionItems = remember {
        listOf(
            PermissionItem(
                "Notifications",
                "Allow order alerts and foreground-service notifications.",
                { act ->
                    Build.VERSION.SDK_INT < 33 ||
                        (act.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) ==
                            android.content.pm.PackageManager.PERMISSION_GRANTED &&
                            NotificationManagerCompat.from(act).areNotificationsEnabled())
                },
                { act ->
                    if (Build.VERSION.SDK_INT >= 33 &&
                        act.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) !=
                        android.content.pm.PackageManager.PERMISSION_GRANTED
                    ) {
                        notificationPermission.launch(android.Manifest.permission.POST_NOTIFICATIONS)
                    } else {
                        act.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, act.packageName))
                    }
                }
            ),
            PermissionItem(
                "Full-screen alerts",
                "Permit urgent order alerts to open over the lock screen.",
                { act -> Build.VERSION.SDK_INT < 34 || act.getSystemService(android.app.NotificationManager::class.java).canUseFullScreenIntent() },
                { act ->
                    if (Build.VERSION.SDK_INT >= 34) {
                        act.startActivity(Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:${act.packageName}")))
                    }
                }
            ),
            PermissionItem(
                "Display over other apps",
                "Allow the active order alert to remain visible above other apps.",
                { act -> Settings.canDrawOverlays(act) },
                { act -> act.startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${act.packageName}"))) }
            ),
            PermissionItem(
                "Unrestricted battery use",
                "Reduce the chance that Android stops order listening in the background.",
                { act ->
                    val power = act.getSystemService(PowerManager::class.java)
                    power.isIgnoringBatteryOptimizations(act.packageName)
                },
                { act -> act.startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${act.packageName}"))) }
            ),
            PermissionItem(
                "Exact alarms",
                "Allow scheduled order reminders to run on time.",
                { act -> Build.VERSION.SDK_INT < 31 || act.getSystemService(android.app.AlarmManager::class.java).canScheduleExactAlarms() },
                { act ->
                    if (Build.VERSION.SDK_INT >= 31) {
                        act.startActivity(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:${act.packageName}")))
                    }
                }
            )
        )
    }

    androidx.compose.runtime.DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) refresh++
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    val grants = remember(refresh) {
        permissionItems.map { item -> item.isGranted(context as Activity) }
    }
    val allGranted = grants.all { it }

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column {
                Text("NIGHTERS", color = NightersOrange, style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Black)
                Text("${role.label} setup", color = NightersWhite, style = MaterialTheme.typography.titleLarge)
            }
            Button(
                onClick = {
                    repository.signOut()
                    onSignedOut()
                },
                colors = ButtonDefaults.textButtonColors(contentColor = NightersCoral)
            ) {
                Text("Sign out")
            }
        }
        Spacer(Modifier.height(12.dp))
        Text(
            if (allGranted) "All required access is ready." else "Allow every item before continuing. Android opens its own settings page for each permission.",
            color = Color.LightGray
        )
        Spacer(Modifier.height(20.dp))

        permissionItems.forEachIndexed { index, item ->
            Surface(
                color = Color(0xFF171717),
                shape = MaterialTheme.shapes.large,
                modifier = Modifier.fillMaxWidth().padding(bottom = 10.dp)
            ) {
                Row(
                    modifier = Modifier.padding(16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(item.title, fontWeight = FontWeight.Bold)
                        Text(item.description, color = Color.LightGray, style = MaterialTheme.typography.bodySmall)
                        Text(if (grants[index]) "Granted" else "Required", color = if (grants[index]) NightersOrange else NightersCoral)
                    }
                    if (!grants[index]) {
                        Button(onClick = {
                            if (activity != null) item.openSettings(activity)
                        }) { Text("Allow") }
                    }
                }
            }
        }

        if (allGranted) {
            Spacer(Modifier.height(10.dp))
            Surface(color = Color(0xFF171717), shape = MaterialTheme.shapes.large, modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(18.dp)) {
                    Text("Setup complete", color = NightersOrange, fontWeight = FontWeight.Bold)
                    Text("Your ${role.label.lowercase()} workspace is ready for the next build phase.", color = NightersWhite)
                }
            }
        }
    }
}
