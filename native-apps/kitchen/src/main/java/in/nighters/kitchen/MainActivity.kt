package `in`.nighters.kitchen

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import `in`.nighters.shared.NightersStaffApp
import `in`.nighters.shared.StaffRole

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { NightersStaffApp(StaffRole.KITCHEN) }
    }
}
