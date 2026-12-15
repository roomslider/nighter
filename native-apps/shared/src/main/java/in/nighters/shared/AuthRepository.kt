package `in`.nighters.shared

import android.content.Context
import `in`.nighters.nativeapps.shared.BuildConfig
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

class AuthRepository(context: Context) {
    private val preferences by lazy {
        val masterKey = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        EncryptedSharedPreferences.create(
            context,
            "staff_session",
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        )
    }

    private val baseUrl = BuildConfig.SUPABASE_URL.trimEnd('/')
    private val apiUrl = BuildConfig.NIGHTERS_API_URL.trimEnd('/')
    private val anonKey = BuildConfig.SUPABASE_ANON_KEY

    suspend fun sendOtp(phone: String) = withContext(Dispatchers.IO) {
        requireConfiguration()
        request(
            path = "/auth/v1/otp",
            method = "POST",
            body = JSONObject().put("phone", phone).put("create_user", false),
            authenticated = false
        )
    }

    suspend fun verifyOtp(phone: String, otp: String, expectedRole: StaffRole) =
        withContext(Dispatchers.IO) {
            requireConfiguration()
            val response = request(
                path = "/api/auth/verify-phone",
                method = "POST",
                body = JSONObject().put("phone", phone).put("otp", otp),
                authenticated = false,
                apiBaseUrl = apiUrl
            )
            val session = response.getJSONObject("session")
            val candidate = StaffSession(
                accessToken = session.getString("access_token"),
                refreshToken = session.getString("refresh_token")
            )
            verifyRole(candidate.accessToken, expectedRole)
            save(candidate)
            candidate
        }

    suspend fun restore(expectedRole: StaffRole): StaffSession? = withContext(Dispatchers.IO) {
        requireConfiguration()
        val saved = load() ?: return@withContext null
        try {
            verifyRole(saved.accessToken, expectedRole)
            saved
        } catch (_: Exception) {
            try {
                val refreshed = request(
                    path = "/auth/v1/token?grant_type=refresh_token",
                    method = "POST",
                    body = JSONObject().put("refresh_token", saved.refreshToken),
                    authenticated = false
                )
                val candidate = StaffSession(
                    accessToken = refreshed.getString("access_token"),
                    refreshToken = refreshed.getString("refresh_token")
                )
                verifyRole(candidate.accessToken, expectedRole)
                save(candidate)
                candidate
            } catch (_: Exception) {
                clear()
                null
            }
        }
    }

    fun signOut() {
        clear()
    }

    private fun verifyRole(accessToken: String, expectedRole: StaffRole) {
        val user = request(
            path = "/auth/v1/user",
            method = "GET",
            authenticated = true,
            accessToken = accessToken
        )
        val actualRole = user.optJSONObject("app_metadata")?.optString("role")
        val requiredRole = expectedRole.name.lowercase()
        if (actualRole != requiredRole) {
            throw IllegalStateException("This account is not authorized for the ${expectedRole.label.lowercase()} app.")
        }
    }

    private fun save(session: StaffSession) {
        preferences.edit()
            .putString("access_token", session.accessToken)
            .putString("refresh_token", session.refreshToken)
            .apply()
    }

    private fun load(): StaffSession? {
        val access = preferences.getString("access_token", null) ?: return null
        val refresh = preferences.getString("refresh_token", null) ?: return null
        return StaffSession(access, refresh)
    }

    private fun clear() {
        preferences.edit().clear().apply()
    }

    private fun requireConfiguration() {
        if (baseUrl.isBlank() || anonKey.isBlank() || apiUrl.isBlank()) {
            throw IllegalStateException("Native backend configuration is missing. Set SUPABASE_URL, SUPABASE_ANON_KEY, and NIGHTERS_API_URL in the build environment.")
        }
    }

    private fun request(
        path: String,
        method: String,
        body: JSONObject? = null,
        authenticated: Boolean,
        accessToken: String? = null,
        apiBaseUrl: String? = null
    ): JSONObject {
        val target = (apiBaseUrl ?: baseUrl) + path
        val connection = (URL(target).openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 15_000
            readTimeout = 15_000
            setRequestProperty("Accept", "application/json")
            if (apiBaseUrl == null) setRequestProperty("apikey", anonKey)
            if (authenticated) {
                setRequestProperty("Authorization", "Bearer ${accessToken ?: error("Missing access token")}")
            }
            if (body != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
        }

        try {
            if (body != null) connection.outputStream.use { it.write(body.toString().toByteArray()) }
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val text = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
            if (status !in 200..299) {
                val message = runCatching { JSONObject(text).optString("error") }.getOrNull()
                    ?.takeIf(String::isNotBlank)
                    ?: "Request failed. Please try again."
                throw IllegalStateException(message)
            }
            return if (text.isBlank()) JSONObject() else JSONObject(text)
        } finally {
            connection.disconnect()
        }
    }
}
