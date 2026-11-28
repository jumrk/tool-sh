using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using SlotIntel.Windows.Models;

namespace SlotIntel.Windows.Overlay;

/// <summary>
/// Read-only topmost transparent floating Baccarat AI HUD overlay.
/// Surfaces the 3 instant simpleDecision answers (Bet Side/Action, Bet Amount + Safe Range, EV & Tie Warning)
/// plus Bead Plate/Big Road streak, 8-deck probabilities, and bankroll risk telemetry.
/// </summary>
public sealed class FloatingOverlayForm : Form
{
    private const int GwlExStyle = -20;
    private const int WsExTransparent = 0x00000020;
    private const int WsExToolWindow = 0x00000080;
    private const int WsExTopmost = 0x00000008;
    private const int WsExLayered = 0x00080000;

    [DllImport("user32.dll", EntryPoint = "GetWindowLong")]
    private static extern int GetWindowLong32(IntPtr hWnd, int nIndex);

    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtr")]
    private static extern IntPtr GetWindowLongPtr64(IntPtr hWnd, int nIndex);

    [DllImport("user32.dll", EntryPoint = "SetWindowLong")]
    private static extern int SetWindowLong32(IntPtr hWnd, int nIndex, int dwNewLong);

    [DllImport("user32.dll", EntryPoint = "SetWindowLongPtr")]
    private static extern IntPtr SetWindowLongPtr64(IntPtr hWnd, int nIndex, IntPtr dwNewLong);

    private static IntPtr GetWindowLongPtr(IntPtr hWnd, int nIndex) =>
        IntPtr.Size == 8 ? GetWindowLongPtr64(hWnd, nIndex) : new IntPtr(GetWindowLong32(hWnd, nIndex));

    private static IntPtr SetWindowLongPtr(IntPtr hWnd, int nIndex, IntPtr dwNewLong) =>
        IntPtr.Size == 8 ? SetWindowLongPtr64(hWnd, nIndex, dwNewLong) : new IntPtr(SetWindowLong32(hWnd, nIndex, dwNewLong.ToInt32()));

    private readonly Label _headerLabel;
    private readonly Label _tableLabel;
    private readonly Label _statusBadge;
    private readonly Label _recommendedBetLabel;
    private readonly Label _evLabel;
    private readonly Label _plainReasonLabel;
    private readonly Label _roadmapLabel;
    private readonly Label _forecastLabel;
    private readonly Label _geminiLabel;
    private readonly Label _riskLabel;
    private readonly Label _disclaimerLabel;

    public bool IsClickThrough { get; private set; } = true;

    public FloatingOverlayForm()
    {
        Text = "SlotIntel Overlay";
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.Manual;
        Location = new Point(24, 24);
        Size = new Size(404, 378);
        BackColor = Color.FromArgb(18, 22, 31);
        Opacity = 0.92;
        TopMost = true;
        ShowInTaskbar = false;

        var layout = new TableLayoutPanel
        {
            Dock = DockStyle.Fill,
            ColumnCount = 1,
            RowCount = 11,
            Padding = new Padding(12, 10, 12, 10),
            BackColor = Color.FromArgb(18, 22, 31)
        };

        _headerLabel = CreateLabel("SLOT INTEL • BACCARAT AI (CHỈ QUAN SÁT)", 8.5f, FontStyle.Bold, Color.FromArgb(148, 163, 184));
        _tableLabel = CreateLabel("Bàn: Chưa nhận diện | 0 ván", 9.5f, FontStyle.Bold, Color.White);
        _statusBadge = new Label
        {
            Text = "ĐẶT NHÀ CÁI (B)",
            AutoSize = false,
            Dock = DockStyle.Fill,
            Height = 34,
            TextAlign = ContentAlignment.MiddleCenter,
            Font = new Font("Segoe UI", 11f, FontStyle.Bold),
            ForeColor = Color.White,
            BackColor = Color.FromArgb(199, 46, 56),
            Margin = new Padding(0, 4, 0, 4)
        };
        _recommendedBetLabel = CreateLabel("Cược đề xuất: -- | Vùng an toàn (≤2%): --", 9.5f, FontStyle.Bold, Color.FromArgb(134, 239, 172));
        _evLabel = CreateLabel("EV: Nhà Cái -1.06% | Nhà Con -1.24% | Tránh Hòa (-14.36%)", 8.8f, FontStyle.Bold, Color.FromArgb(251, 146, 60));
        _plainReasonLabel = CreateLabel("Lý do: Ưu tiên Nhà Cái (House Edge thấp nhất). Không gấp thếp.", 8.5f, FontStyle.Regular, Color.FromArgb(226, 232, 240));
        _roadmapLabel = CreateLabel("Bảng cầu: B 0 / P 0 / T 0 | Chưa có bệt", 8.8f, FontStyle.Regular, Color.FromArgb(250, 204, 21));
        _forecastLabel = CreateLabel("Xác suất 8 bộ bài: B 45.86% | P 44.62% | T 9.52%", 8.8f, FontStyle.Regular, Color.FromArgb(167, 243, 208));
        _geminiLabel = CreateLabel("Cố vấn Gemini: Chờ cấu hình / phân tích cầu", 8.5f, FontStyle.Bold, Color.FromArgb(192, 132, 252));
        _riskLabel = CreateLabel("Quản trị vốn: An toàn • Không Martingale", 8.5f, FontStyle.Bold, Color.FromArgb(253, 186, 116));
        _disclaimerLabel = CreateLabel("Không tự đặt cược • Không đảm bảo thắng • Click-through: BẬT", 7.8f, FontStyle.Regular, Color.FromArgb(148, 163, 184));

        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 40));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));

        layout.Controls.Add(_headerLabel, 0, 0);
        layout.Controls.Add(_tableLabel, 0, 1);
        layout.Controls.Add(_statusBadge, 0, 2);
        layout.Controls.Add(_recommendedBetLabel, 0, 3);
        layout.Controls.Add(_evLabel, 0, 4);
        layout.Controls.Add(_plainReasonLabel, 0, 5);
        layout.Controls.Add(_roadmapLabel, 0, 6);
        layout.Controls.Add(_forecastLabel, 0, 7);
        layout.Controls.Add(_geminiLabel, 0, 8);
        layout.Controls.Add(_riskLabel, 0, 9);
        layout.Controls.Add(_disclaimerLabel, 0, 10);

        Controls.Add(layout);

        MouseDown += OnOverlayMouseDown;
        Paint += (_, e) =>
        {
            using var pen = new Pen(Color.FromArgb(71, 85, 105), 1);
            e.Graphics.DrawRectangle(pen, 0, 0, Width - 1, Height - 1);
        };
    }

    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.ExStyle |= WsExTopmost | WsExToolWindow | WsExLayered;
            if (IsClickThrough)
            {
                cp.ExStyle |= WsExTransparent;
            }
            return cp;
        }
    }

    protected override bool ShowWithoutActivation => true;

    public void SetClickThrough(bool enabled)
    {
        IsClickThrough = enabled;
        if (IsHandleCreated)
        {
            var exStyle = GetWindowLongPtr(Handle, GwlExStyle).ToInt64();
            if (enabled) exStyle |= WsExTransparent;
            else exStyle &= ~WsExTransparent;
            exStyle |= WsExTopmost | WsExToolWindow | WsExLayered;
            SetWindowLongPtr(Handle, GwlExStyle, new IntPtr(exStyle));
        }

        _disclaimerLabel.Text = $"Không tự đặt cược • Không đảm bảo thắng • Click-through: {(enabled ? "BẬT" : "TẮT (có thể kéo)")}";
    }

    public void UpdateAnalysis(AnalysisSnapshotDto snapshot, string? fallbackTableName = null, string? visionState = null)
    {
        if (InvokeRequired)
        {
            BeginInvoke(() => UpdateAnalysis(snapshot, fallbackTableName, visionState));
            return;
        }

        var tableName = snapshot.Session?.EffectiveTableName ?? fallbackTableName ?? "Chưa nhận diện";
        var hands = snapshot.Session?.EffectiveHandCount ?? 0;
        var stateTag = string.IsNullOrWhiteSpace(visionState) ? string.Empty : $" • {visionState}";
        _tableLabel.Text = $"{tableName} • {hands} ván{stateTag}";

        var rec = snapshot.Recommendation;
        var simple = snapshot.EffectiveSimpleDecision;
        var status = RecommendationStatuses.IsKnown(rec?.Status) ? rec!.Status : RecommendationStatuses.PauseObserve;
        var betAction = !string.IsNullOrWhiteSpace(simple?.BetAction) ? simple!.BetAction! : status;

        _statusBadge.Text = betAction;
        _statusBadge.BackColor = GetStatusColor(status, betAction);

        var recBet = simple?.RecommendedBetAmount ?? rec?.SuggestedBet ?? rec?.CurrentBet;
        var betText = recBet is not null ? $"{recBet:N0}đ/ván" : "--";
        var rangeText = simple?.SafeBetRange?.Min is not null && simple.SafeBetRange.Max is not null
            ? $"{simple.SafeBetRange.Min:N0}–{simple.SafeBetRange.Max:N0}đ"
            : "--";
        _recommendedBetLabel.Text = $"Cược: {betText} | An toàn: {rangeText}";

        var evText = !string.IsNullOrWhiteSpace(simple?.EvSummary)
            ? simple!.EvSummary!
            : "EV: B -1.06% | P -1.24% | Tránh Hòa (-14.36%)";
        _evLabel.Text = Truncate(evText, 74);

        var reasonText = !string.IsNullOrWhiteSpace(simple?.PlainReason)
            ? simple!.PlainReason!
            : (rec?.Reason ?? "Tiếp tục quan sát dữ liệu ván Baccarat.");
        _plainReasonLabel.Text = $"Lý do: {Truncate(reasonText, 92)}";

        var road = snapshot.Roadmap;
        if (road is not null)
        {
            var streak = !string.IsNullOrWhiteSpace(road.EffectiveStreakSide) && road.EffectiveStreakLength > 0
                ? $"Bệt {road.EffectiveStreakSide}×{road.EffectiveStreakLength}"
                : "Chưa có bệt";
            _roadmapLabel.Text = $"Bảng cầu: B {road.BankerCount} / P {road.PlayerCount} / T {road.TieCount} • {streak}";
        }

        var forecast = snapshot.NextHandForecast;
        var bPct = forecast?.BankerProbPct ?? 45.86;
        var pPct = forecast?.PlayerProbPct ?? 44.62;
        var tPct = forecast?.TieProbPct ?? 9.52;
        var conf = rec?.Confidence is not null ? $"{rec.Confidence.Value * 100:F0}%" : "--";
        _forecastLabel.Text = $"Xác suất: B {bPct:F2}% | P {pPct:F2}% | T {tPct:F2}% (Tin cậy {conf})";

        var gemini = snapshot.GeminiAdvisor;
        if (gemini is not null && gemini.Enabled)
        {
            var gSide = string.IsNullOrWhiteSpace(gemini.SuggestedSide) ? "?" : gemini.SuggestedSide;
            var gConf = gemini.Confidence is not null ? $"{gemini.Confidence.Value * 100:F0}%" : "--";
            var gModel = string.IsNullOrWhiteSpace(gemini.Model) ? "gemini" : gemini.Model;
            var gDetail = !string.IsNullOrWhiteSpace(gemini.PatternRead) ? gemini.PatternRead : gemini.VietnameseReason;
            _geminiLabel.Text = Truncate($"Gemini ({gModel}): {gSide} {gConf} • {gDetail}", 78);
        }
        else if (gemini is not null && !string.IsNullOrWhiteSpace(gemini.VietnameseReason))
        {
            _geminiLabel.Text = Truncate($"Gemini: {gemini.VietnameseReason}", 78);
        }

        var risk = snapshot.EffectiveRisk;
        var riskWarning = risk?.EffectiveWarning ?? rec?.EffectiveExpectedRiskText ?? "Theo dõi ngân sách an toàn";
        _riskLabel.Text = $"Quản trị vốn: {Truncate(riskWarning, 70)}";
        _riskLabel.ForeColor = (risk?.IsStopTriggered == true || status == RecommendationStatuses.StopSession || betAction.Contains("DỪNG"))
            ? Color.FromArgb(248, 113, 113)
            : Color.FromArgb(253, 186, 116);
    }

    public static Color GetStatusColor(string status, string? betAction = null)
    {
        var check = (betAction ?? status).ToUpperInvariant();
        if (check.Contains("DỪNG")) return Color.FromArgb(220, 38, 38);
        if (check.Contains("NHÀ CÁI") || check.Contains("(B)")) return Color.FromArgb(199, 46, 56);
        if (check.Contains("NHÀ CON") || check.Contains("(P)")) return Color.FromArgb(37, 99, 235);
        if (check.Contains("ĐỨNG NGOÀI") || check.Contains("QUAN SÁT")) return Color.FromArgb(217, 119, 6);

        return status switch
        {
            RecommendationStatuses.BetBanker => Color.FromArgb(199, 46, 56),
            RecommendationStatuses.BetPlayer => Color.FromArgb(37, 99, 235),
            RecommendationStatuses.PauseObserve => Color.FromArgb(217, 119, 6),
            RecommendationStatuses.StopSession => Color.FromArgb(220, 38, 38),
            _ => Color.FromArgb(51, 65, 85)
        };
    }

    private static Label CreateLabel(string text, float size, FontStyle style, Color color) => new()
    {
        Text = text,
        AutoSize = true,
        MaximumSize = new Size(376, 0),
        Font = new Font("Segoe UI", size, style),
        ForeColor = color,
        Margin = new Padding(0, 2, 0, 2)
    };

    private static string Truncate(string input, int maxLen) =>
        input.Length <= maxLen ? input : input[..(maxLen - 1)] + "…";

    private void OnOverlayMouseDown(object? sender, MouseEventArgs e)
    {
        if (IsClickThrough || e.Button != MouseButtons.Left)
        {
            return;
        }

        Capture = false;
        var msg = Message.Create(Handle, 0x00A1, new IntPtr(2), IntPtr.Zero);
        WndProc(ref msg);
    }
}
