package com.slotintel.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.slotintel.android.model.AnalysisSnapshot
import com.slotintel.android.model.RecommendationStatus

@Composable
fun DashboardScreen(
    snapshot: AnalysisSnapshot,
    isObserving: Boolean,
    onToggleObservation: () -> Unit,
    modifier: Modifier = Modifier
) {
    val bgColor = Color(0xFF0F172A)
    val cardColor = Color(0xFF1E293B)
    val simple = snapshot.simpleDecision
    val rec = snapshot.recommendation
    val road = snapshot.roadmap
    val forecast = snapshot.nextHandForecast

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(bgColor)
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Text(
            text = "SlotIntel Baccarat AI (Read-Only)",
            style = MaterialTheme.typography.titleMedium,
            color = Color.White,
            fontWeight = FontWeight.Bold
        )
        Text(
            text = "Bàn: ${snapshot.session?.tableName ?: "Chưa nhận diện"} • ${snapshot.session?.totalHands ?: 0} ván",
            style = MaterialTheme.typography.bodyMedium,
            color = Color(0xFFCBD5E1)
        )

        Card(
            colors = CardDefaults.cardColors(containerColor = statusComposeColor(rec.status, simple.betAction)),
            shape = RoundedCornerShape(12.dp),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(14.dp)) {
                Text(
                    text = simple.betAction,
                    style = MaterialTheme.typography.titleLarge,
                    color = Color.White,
                    fontWeight = FontWeight.Bold
                )
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = simple.plainReason.ifBlank { rec.reason.ifBlank { "Ưu tiên Nhà Cái (1.06% House Edge). Không gấp thếp." } },
                    style = MaterialTheme.typography.bodySmall,
                    color = Color.White.copy(alpha = 0.92f)
                )
                Spacer(modifier = Modifier.height(6.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text("Đề xuất: ${simple.recommendedBetAmount?.toInt() ?: 0}đ", color = Color.White)
                    Text("An toàn: ${simple.safeBetRange?.min?.toInt() ?: 0}-${simple.safeBetRange?.max?.toInt() ?: 0}đ", color = Color.White)
                    val confPct = rec.confidence?.let { (if (it <= 1.0) it * 100 else it).toInt() } ?: 0
                    Text("Tin cậy: $confPct%", color = Color.White)
                }
            }
        }

        Card(
            colors = CardDefaults.cardColors(containerColor = cardColor),
            shape = RoundedCornerShape(12.dp),
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, Color(0xFF334155), RoundedCornerShape(12.dp))
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("So sánh EV & Bảng Cầu Baccarat", color = Color(0xFFFACC15), fontWeight = FontWeight.SemiBold)
                Text(simple.evSummary, color = Color(0xFFFB923C), style = MaterialTheme.typography.bodySmall)
                Text(
                    text = "B: ${road.bankerCount} • P: ${road.playerCount} • T: ${road.tieCount}" +
                        (road.currentStreakSide?.let { " • Bệt ${it}x${road.currentStreakLength}" } ?: ""),
                    color = Color.White
                )
                Text(
                    text = "3 Đường Phụ: Big Eye ${road.bigEyeBoy.takeLast(8).joinToString("")} | Small ${road.smallRoad.takeLast(8).joinToString("")} | Cockroach ${road.cockroachPig.takeLast(8).joinToString("")}",
                    style = MaterialTheme.typography.bodySmall,
                    color = Color(0xFF7DD3FC)
                )
                Text(road.patternNote, style = MaterialTheme.typography.labelSmall, color = Color(0xFF94A3B8))
            }
        }

        Card(
            colors = CardDefaults.cardColors(containerColor = cardColor),
            shape = RoundedCornerShape(12.dp),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("Xác suất 8 bộ bài & Quản trị vốn", color = Color(0xFF6EE7B7), fontWeight = FontWeight.SemiBold)
                Text(
                    text = String.format("B %.2f%% | P %.2f%% | T %.2f%%", forecast.bankerProbPct, forecast.playerProbPct, forecast.tieProbPct),
                    color = Color.White
                )
                Text(forecast.uncertaintyNote, style = MaterialTheme.typography.bodySmall, color = Color(0xFFCBD5E1))
                Text(
                    text = "Quản trị vốn: ${snapshot.risk.warning}",
                    color = if (snapshot.risk.stopLossTriggered) Color(0xFFF87171) else Color(0xFFFDBA74),
                    fontWeight = FontWeight.Medium
                )
                Text(
                    text = "MediaProjection chỉ đọc màn hình theo quyền hệ thống. Không tự đặt cược, không gấp thếp Martingale.",
                    style = MaterialTheme.typography.labelSmall,
                    color = Color(0xFF94A3B8)
                )
            }
        }

        Button(
            onClick = onToggleObservation,
            modifier = Modifier.fillMaxWidth()
        ) {
            Text(if (isObserving) "Dừng quan sát MediaProjection" else "Bắt đầu quan sát MediaProjection")
        }
    }
}

private fun statusComposeColor(status: RecommendationStatus, action: String): Color {
    val upper = action.uppercase()
    return when {
        upper.contains("DỪNG") || status == RecommendationStatus.STOP_SESSION -> Color(0xFFB91C1C)
        upper.contains("NHÀ CÁI") || upper.contains("(B)") || status == RecommendationStatus.BET_BANKER -> Color(0xFFC72E38)
        upper.contains("NHÀ CON") || upper.contains("(P)") || status == RecommendationStatus.BET_PLAYER -> Color(0xFF1D4ED8)
        else -> Color(0xFFD97706)
    }
}
