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
    val rec = snapshot.recommendation

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(bgColor)
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Text(
            text = "SlotIntel Android Observer (Read-Only)",
            style = MaterialTheme.typography.titleMedium,
            color = Color.White,
            fontWeight = FontWeight.Bold
        )
        Text(
            text = "Trò chơi: ${snapshot.session?.gameName ?: "Chưa nhận diện"} • ${snapshot.session?.totalSpins ?: 0} vòng",
            style = MaterialTheme.typography.bodyMedium,
            color = Color(0xFFCBD5E1)
        )

        Card(
            colors = CardDefaults.cardColors(containerColor = statusComposeColor(rec.status)),
            shape = RoundedCornerShape(12.dp),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(14.dp)) {
                Text(
                    text = rec.status.label,
                    style = MaterialTheme.typography.titleLarge,
                    color = Color.White,
                    fontWeight = FontWeight.Bold
                )
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = rec.reason.ifBlank { "Đang thu thập dữ liệu quan sát phiên chơi." },
                    style = MaterialTheme.typography.bodySmall,
                    color = Color.White.copy(alpha = 0.9f)
                )
                Spacer(modifier = Modifier.height(6.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text("Cược: ${rec.currentBet?.toInt() ?: 0}", color = Color.White)
                    Text("Đề xuất: ${rec.suggestedBet?.toInt() ?: 0}", color = Color.White)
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
                Text("Thống kê Scatter & Kiểm định", color = Color(0xFFFACC15), fontWeight = FontWeight.SemiBold)
                Text(
                    text = "Tổng Scatter: ${snapshot.scatterBonus.scatterCount} • Chuỗi chưa thấy: ${snapshot.scatterBonus.spinsSinceLastScatter} vòng",
                    color = Color.White
                )
                Text(
                    text = snapshot.scatterBonus.hypothesisVerdict,
                    style = MaterialTheme.typography.bodySmall,
                    color = Color(0xFF7DD3FC)
                )
            }
        }

        Card(
            colors = CardDefaults.cardColors(containerColor = cardColor),
            shape = RoundedCornerShape(12.dp),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("RTP, Biến động & Cảnh báo bất định", color = Color(0xFF6EE7B7), fontWeight = FontWeight.SemiBold)
                val obsRtp = snapshot.rtpVolatility.observedRtp?.let { String.format("%.2f%%", it) } ?: "--"
                val theoRtp = snapshot.rtpVolatility.theoreticalRtp?.let { String.format("%.2f%%", it) } ?: "--"
                Text("RTP quan sát: $obsRtp | Lý thuyết: $theoRtp", color = Color.White)
                Text("Độ đủ mẫu: ${snapshot.rtpVolatility.sampleAdequacy}", color = Color(0xFFCBD5E1))
                Text(
                    text = "Cảnh báo vốn: ${snapshot.risk.warning}",
                    color = if (snapshot.risk.stopLossTriggered) Color(0xFFF87171) else Color(0xFFFDBA74),
                    fontWeight = FontWeight.Medium
                )
                Text(
                    text = "MediaProjection chỉ đọc màn hình sau khi người dùng cấp quyền. Các vòng quay RNG độc lập; không có tự động đặt cược.",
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

private fun statusComposeColor(status: RecommendationStatus): Color = when (status) {
    RecommendationStatus.KEEP -> Color(0xFF1D4ED8)
    RecommendationStatus.REDUCE_BET -> Color(0xFFD97706)
    RecommendationStatus.CONSIDER_INCREASE -> Color(0xFF15803D)
    RecommendationStatus.DO_NOT_BUY_BONUS -> Color(0xFF7E22CE)
    RecommendationStatus.STOP_SESSION -> Color(0xFFB91C1C)
}
