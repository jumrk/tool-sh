using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using SlotIntel.Windows.Models;

namespace SlotIntel.Windows.Overlay;

/// <summary>
/// Read-only topmost transparent floating HUD overlay.
/// Surfaces the 3 instant simpleDecision answers (Bet Action, Bet Amount + Safe Range, Buy Bonus Decision)
/// plus Scatter, RTP, and risk telemetry. Supports toggleable WS_EX_TRANSPARENT click-through.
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
    private readonly Label _gameLabel;
    private readonly Label _statusBadge;
    private readonly Label _recommendedBetLabel;
    private readonly Label _buyBonusLabel;
    private readonly Label _plainReasonLabel;
    private readonly Label _scatterLabel;
    private readonly Label _verdictLabel;
    private readonly Label _rtpLabel;
    private readonly Label _riskLabel;
    private readonly Label _disclaimerLabel;

    public bool IsClickThrough { get; private set; } = true;

    public FloatingOverlayForm()
    {
        Text = "SlotIntel Overlay";
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.Manual;
        Location = new Point(24, 24);
        Size = new Size(396, 360);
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

        _headerLabel = CreateLabel("SLOT INTEL • QUYẾT ĐỊNH NHANH (CHỈ QUAN SÁT)", 8.5f, FontStyle.Bold, Color.FromArgb(148, 163, 184));
        _gameLabel = CreateLabel("Trò chơi: Chưa nhận diện | Phiên: --", 9.5f, FontStyle.Bold, Color.White);
        _statusBadge = new Label
        {
            Text = "GIỮ NGUYÊN (GIỮ NGUYÊN)",
            AutoSize = false,
            Dock = DockStyle.Fill,
            Height = 34,
            TextAlign = ContentAlignment.MiddleCenter,
            Font = new Font("Segoe UI", 11f, FontStyle.Bold),
            ForeColor = Color.White,
            BackColor = Color.FromArgb(30, 64, 175),
            Margin = new Padding(0, 4, 0, 4)
        };
        _recommendedBetLabel = CreateLabel("Quay / vòng: -- | Vùng an toàn: --", 9.5f, FontStyle.Bold, Color.FromArgb(134, 239, 172));
        _buyBonusLabel = CreateLabel("Mua Hũ: CHƯA ĐỦ DỮ LIỆU MUA HŨ", 9f, FontStyle.Bold, Color.FromArgb(216, 180, 254));
        _plainReasonLabel = CreateLabel("Lý do: Đang thu thập vòng quay đầu tiên để đánh giá.", 8.5f, FontStyle.Regular, Color.FromArgb(226, 232, 240));
        _scatterLabel = CreateLabel("Scatter: 0 | Chuỗi chưa thấy: 0 vòng", 8.8f, FontStyle.Regular, Color.FromArgb(250, 204, 21));
        _verdictLabel = CreateLabel("Kiểm định Scatter: Đang chờ dữ liệu đủ mẫu", 8.3f, FontStyle.Italic, Color.FromArgb(186, 230, 253));
        _rtpLabel = CreateLabel("RTP quan sát: -- | Lý thuyết: -- | Tin cậy: --", 8.8f, FontStyle.Regular, Color.FromArgb(167, 243, 208));
        _riskLabel = CreateLabel("Rủi ro vốn: Chưa có cảnh báo", 8.5f, FontStyle.Bold, Color.FromArgb(253, 186, 116));
        _disclaimerLabel = CreateLabel("RNG độc lập • Không can thiệp cược • Click-through: BẬT", 7.8f, FontStyle.Regular, Color.FromArgb(148, 163, 184));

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
        layout.Controls.Add(_gameLabel, 0, 1);
        layout.Controls.Add(_statusBadge, 0, 2);
        layout.Controls.Add(_recommendedBetLabel, 0, 3);
        layout.Controls.Add(_buyBonusLabel, 0, 4);
        layout.Controls.Add(_plainReasonLabel, 0, 5);
        layout.Controls.Add(_scatterLabel, 0, 6);
        layout.Controls.Add(_verdictLabel, 0, 7);
        layout.Controls.Add(_rtpLabel, 0, 8);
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
            if (enabled)
            {
                exStyle |= WsExTransparent;
            }
            else
            {
                exStyle &= ~WsExTransparent;
            }

            exStyle |= WsExTopmost | WsExToolWindow | WsExLayered;
            SetWindowLongPtr(Handle, GwlExStyle, new IntPtr(exStyle));
        }

        _disclaimerLabel.Text = $"RNG độc lập • Không can thiệp cược • Click-through: {(enabled ? "BẬT" : "TẮT (có thể kéo)")}";
    }

    public void UpdateAnalysis(AnalysisSnapshotDto snapshot, string? fallbackGameName = null, string? visionState = null)
    {
        if (InvokeRequired)
        {
            BeginInvoke(() => UpdateAnalysis(snapshot, fallbackGameName, visionState));
            return;
        }

        var gameName = snapshot.Session?.GameName ?? fallbackGameName ?? "Chưa nhận diện";
        var spins = snapshot.Session?.TotalSpins ?? snapshot.Session?.SpinCount ?? 0;
        var stateTag = string.IsNullOrWhiteSpace(visionState) ? string.Empty : $" • {visionState}";
        _gameLabel.Text = $"{gameName} • {spins} vòng{stateTag}";

        var rec = snapshot.Recommendation;
        var simple = snapshot.EffectiveSimpleDecision;
        var status = RecommendationStatuses.IsKnown(rec?.Status) ? rec!.Status : RecommendationStatuses.Keep;
        var betAction = !string.IsNullOrWhiteSpace(simple?.BetAction) ? simple!.BetAction! : status;

        _statusBadge.Text = string.Equals(betAction, status, StringComparison.Ordinal)
            ? betAction
            : $"{betAction} ({status})";
        _statusBadge.BackColor = GetStatusColor(status, betAction);

        var recBet = simple?.RecommendedBetAmount ?? rec?.SuggestedBet ?? rec?.CurrentBet;
        var betText = recBet is not null ? $"{recBet:N0}đ/vòng" : "--";
        var rangeText = simple?.SafeBetRange?.Min is not null && simple.SafeBetRange.Max is not null
            ? $"{simple.SafeBetRange.Min:N0}–{simple.SafeBetRange.Max:N0}đ"
            : "--";
        _recommendedBetLabel.Text = $"Quay: {betText} | An toàn: {rangeText}";

        var buyDecision = !string.IsNullOrWhiteSpace(simple?.BuyBonusDecision)
            ? simple!.BuyBonusDecision!
            : "CHƯA ĐỦ DỮ LIỆU MUA HŨ";
        var maxBuyText = simple?.MaxSafeBuyPrice is > 0
            ? $" (Tối đa: {simple.MaxSafeBuyPrice.Value:N0}đ)"
            : string.Empty;
        _buyBonusLabel.Text = $"Mua Hũ: {buyDecision}{maxBuyText}";
        _buyBonusLabel.ForeColor = GetBuyBonusColor(buyDecision);

        var reasonText = !string.IsNullOrWhiteSpace(simple?.PlainReason)
            ? simple!.PlainReason!
            : (rec?.Reason ?? "Tiếp tục quan sát dữ liệu phiên chơi.");
        _plainReasonLabel.Text = $"Lý do: {Truncate(reasonText, 92)}";

        var scatter = snapshot.ScatterBonus;
        var scatterCount = scatter?.EffectiveScatterCount ?? 0;
        var drought = scatter?.SpinsSinceLastScatter ?? 0;
        var perSpin = scatter?.ScattersPerSpin is not null ? $" ({scatter.ScattersPerSpin:F2}/vòng)" : string.Empty;
        _scatterLabel.Text = $"Scatter: {scatterCount}{perSpin} | Chuỗi chưa thấy: {drought} vòng";
        _verdictLabel.Text = $"Kiểm định Scatter: {Truncate(scatter?.EffectiveVerdict ?? "RNG độc lập", 70)}";

        var rtp = snapshot.RtpVolatility;
        var obsRtp = rtp?.EffectiveObservedRtpPercent is not null ? $"{rtp.EffectiveObservedRtpPercent.Value:F2}%" : "--";
        var theoRtp = rtp?.EffectiveTheoreticalRtpPercent is not null ? $"{rtp.EffectiveTheoreticalRtpPercent.Value:F2}%" : "--";
        var conf = rec?.Confidence is not null ? $"{rec.Confidence.Value * 100:F0}%" : "--";
        _rtpLabel.Text = $"RTP: {obsRtp} / {theoRtp} | Tin cậy: {conf}";

        var risk = snapshot.EffectiveRisk;
        var riskWarning = risk?.EffectiveWarning ?? rec?.EffectiveExpectedRiskText ?? "Theo dõi ngân sách an toàn";
        _riskLabel.Text = $"Rủi ro vốn: {Truncate(riskWarning, 70)}";
        _riskLabel.ForeColor = (risk?.IsStopTriggered == true || status == RecommendationStatuses.StopSession || betAction == "DỪNG CHƠI")
            ? Color.FromArgb(248, 113, 113)
            : Color.FromArgb(253, 186, 116);
    }

    public static Color GetStatusColor(string status, string? betAction = null)
    {
        if (string.Equals(betAction, "DỪNG CHƠI", StringComparison.Ordinal))
            return Color.FromArgb(220, 38, 38);
        if (string.Equals(betAction, "NÂNG TIỀN", StringComparison.Ordinal))
            return Color.FromArgb(22, 163, 74);
        if (string.Equals(betAction, "GIẢM TIỀN", StringComparison.Ordinal))
            return Color.FromArgb(217, 119, 6);

        return status switch
        {
            RecommendationStatuses.Keep => Color.FromArgb(37, 99, 235),
            RecommendationStatuses.ReduceBet => Color.FromArgb(217, 119, 6),
            RecommendationStatuses.ConsiderIncrease => Color.FromArgb(22, 163, 74),
            RecommendationStatuses.DoNotBuyBonus => Color.FromArgb(147, 51, 234),
            RecommendationStatuses.StopSession => Color.FromArgb(220, 38, 38),
            _ => Color.FromArgb(51, 65, 85)
        };
    }

    private static Color GetBuyBonusColor(string decision) => decision switch
    {
        "CÓ THỂ CÂN NHẮC MUA HŨ" => Color.FromArgb(134, 239, 172),
        "KHÔNG NÊN MUA HŨ" => Color.FromArgb(248, 113, 113),
        "GAME KHÔNG CÓ MUA HŨ" => Color.FromArgb(148, 163, 184),
        _ => Color.FromArgb(216, 180, 254)
    };

    private static Label CreateLabel(string text, float size, FontStyle style, Color color) => new()
    {
        Text = text,
        AutoSize = true,
        MaximumSize = new Size(370, 0),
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

        // Allow repositioning when click-through is toggled off
        Capture = false;
        var msg = Message.Create(Handle, 0x00A1 /* WM_NCLBUTTONDOWN */, new IntPtr(2 /* HTCAPTION */), IntPtr.Zero);
        WndProc(ref msg);
    }
}
