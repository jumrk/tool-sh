using System.Diagnostics;
using System.Drawing;
using System.Windows.Forms;
using SlotIntel.Windows.Api;
using SlotIntel.Windows.Capture;
using SlotIntel.Windows.Models;

namespace SlotIntel.Windows.Overlay;

public sealed class ControlForm : Form
{
    private readonly WindowCaptureService _captureService = new();
    private readonly FrameThrottler _throttler = new(2.0);
    private readonly FloatingOverlayForm _overlay = new();
    private readonly TextBox _serverUrlBox;
    private readonly TextBox _sessionIdBox;
    private readonly TextBox _filterBox;
    private readonly ComboBox _windowsCombo;
    private readonly NumericUpDown _fpsInput;
    private readonly CheckBox _clickThroughCheck;
    private readonly CheckBox _showOverlayCheck;
    private readonly Button _startStopBtn;
    private readonly ListBox _logBox;

    private AnalysisClient? _apiClient;
    private CancellationTokenSource? _runCts;
    private IReadOnlyList<WindowInfo> _windows = Array.Empty<WindowInfo>();

    public ControlForm(string defaultServerUrl = "http://127.0.0.1:3456")
    {
        Text = "SlotIntel Windows Observer (Read-Only)";
        Size = new Size(640, 470);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(15, 23, 42);
        ForeColor = Color.White;
        Font = new Font("Segoe UI", 9.5f);

        var root = new TableLayoutPanel
        {
            Dock = DockStyle.Fill,
            ColumnCount = 2,
            RowCount = 7,
            Padding = new Padding(14)
        };
        root.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 140));
        root.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));

        _serverUrlBox = new TextBox { Dock = DockStyle.Fill, Text = defaultServerUrl };
        _sessionIdBox = new TextBox { Dock = DockStyle.Fill, PlaceholderText = "Để trống để tự tạo phiên mới" };
        _filterBox = new TextBox { Dock = DockStyle.Fill, PlaceholderText = "Lọc theo tiêu đề cửa sổ (vd: Chrome, Baccarat)..." };
        _windowsCombo = new ComboBox { Dock = DockStyle.Fill, DropDownStyle = ComboBoxStyle.DropDownList };
        _fpsInput = new NumericUpDown
        {
            Minimum = 1,
            Maximum = 10,
            DecimalPlaces = 1,
            Increment = 0.5m,
            Value = 2.0m,
            Width = 90
        };
        _clickThroughCheck = new CheckBox
        {
            Text = "Overlay xuyên chuột (Click-through WS_EX_TRANSPARENT)",
            Checked = true,
            AutoSize = true
        };
        _showOverlayCheck = new CheckBox
        {
            Text = "Hiển thị Floating Overlay",
            Checked = true,
            AutoSize = true
        };

        var refreshBtn = new Button { Text = "Làm mới cửa sổ", AutoSize = true, BackColor = Color.FromArgb(51, 65, 85), FlatStyle = FlatStyle.Flat };
        var openDashBtn = new Button { Text = "Mở Web Dashboard", AutoSize = true, BackColor = Color.FromArgb(30, 64, 175), FlatStyle = FlatStyle.Flat };
        _startStopBtn = new Button { Text = "Bắt đầu quan sát", AutoSize = true, BackColor = Color.FromArgb(22, 163, 74), FlatStyle = FlatStyle.Flat };

        var windowRow = new FlowLayoutPanel { Dock = DockStyle.Fill, AutoSize = true, WrapContents = false };
        _windowsCombo.Width = 310;
        windowRow.Controls.Add(_windowsCombo);
        windowRow.Controls.Add(refreshBtn);

        var optionsRow = new FlowLayoutPanel { Dock = DockStyle.Fill, AutoSize = true };
        optionsRow.Controls.Add(new Label { Text = "FPS:", AutoSize = true, Margin = new Padding(0, 6, 4, 0) });
        optionsRow.Controls.Add(_fpsInput);
        optionsRow.Controls.Add(_showOverlayCheck);
        optionsRow.Controls.Add(_clickThroughCheck);

        var actionRow = new FlowLayoutPanel { Dock = DockStyle.Fill, AutoSize = true };
        actionRow.Controls.Add(_startStopBtn);
        actionRow.Controls.Add(openDashBtn);

        _logBox = new ListBox
        {
            Dock = DockStyle.Fill,
            BackColor = Color.FromArgb(2, 6, 23),
            ForeColor = Color.FromArgb(148, 163, 184),
            BorderStyle = BorderStyle.FixedSingle
        };

        AddRow(root, 0, "AI Server URL:", _serverUrlBox);
        AddRow(root, 1, "Session ID:", _sessionIdBox);
        AddRow(root, 2, "Lọc cửa sổ:", _filterBox);
        AddRow(root, 3, "Cửa sổ mục tiêu:", windowRow);
        AddRow(root, 4, "Tùy chọn HUD:", optionsRow);
        AddRow(root, 5, "Điều khiển:", actionRow);
        root.Controls.Add(_logBox, 0, 6);
        root.SetColumnSpan(_logBox, 2);
        root.RowStyles.Add(new RowStyle(SizeType.Percent, 100));

        Controls.Add(root);

        refreshBtn.Click += (_, _) => RefreshWindows();
        _filterBox.TextChanged += (_, _) => RefreshWindows();
        _fpsInput.ValueChanged += (_, _) => _throttler.SetTargetFps((double)_fpsInput.Value);
        _clickThroughCheck.CheckedChanged += (_, _) => _overlay.SetClickThrough(_clickThroughCheck.Checked);
        _showOverlayCheck.CheckedChanged += (_, _) =>
        {
            if (_showOverlayCheck.Checked) _overlay.Show();
            else _overlay.Hide();
        };
        _startStopBtn.Click += async (_, _) => await ToggleObservationAsync();
        openDashBtn.Click += (_, _) => OpenDashboard();

        Load += (_, _) =>
        {
            _overlay.Show();
            _overlay.SetClickThrough(_clickThroughCheck.Checked);
            RefreshWindows();
            AppendLog("Sẵn sàng. Chế độ chỉ quan sát (không tự đặt cược, không can thiệp RNG).");
        };
        FormClosing += (_, _) =>
        {
            StopObservation();
            _overlay.Close();
        };
    }

    private static void AddRow(TableLayoutPanel panel, int row, string label, Control control)
    {
        panel.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        panel.Controls.Add(new Label
        {
            Text = label,
            AutoSize = true,
            Margin = new Padding(0, 6, 6, 6)
        }, 0, row);
        panel.Controls.Add(control, 1, row);
    }

    private void RefreshWindows()
    {
        _windows = _captureService.EnumerateCandidateWindows(_filterBox.Text);
        _windowsCombo.Items.Clear();
        foreach (var win in _windows)
        {
            _windowsCombo.Items.Add(win);
        }

        if (_windows.Count > 0)
        {
            _windowsCombo.SelectedIndex = 0;
        }

        AppendLog($"Tìm thấy {_windows.Count} cửa sổ hợp lệ.");
    }

    private async Task ToggleObservationAsync()
    {
        if (_runCts is not null)
        {
            StopObservation();
            return;
        }

        if (_windowsCombo.SelectedItem is not WindowInfo selected)
        {
            AppendLog("Vui lòng chọn một cửa sổ game/trình duyệt trước.");
            return;
        }

        _apiClient?.Dispose();
        _apiClient = new AnalysisClient(_serverUrlBox.Text.Trim());
        _throttler.SetTargetFps((double)_fpsInput.Value);
        _throttler.Reset();

        var healthy = await _apiClient.CheckHealthAsync();
        if (!healthy)
        {
            AppendLog($"Cảnh báo: Không kết nối được {_apiClient.BaseUrl}/api/health — vẫn chạy vòng lặp thử lại.");
        }
        else
        {
            AppendLog($"Đã kết nối AI Server tại {_apiClient.BaseUrl}.");
        }

        _runCts = new CancellationTokenSource();
        var ct = _runCts.Token;
        _startStopBtn.Text = "Dừng quan sát";
        _startStopBtn.BackColor = Color.FromArgb(220, 38, 38);

        var sessionId = string.IsNullOrWhiteSpace(_sessionIdBox.Text) ? null : _sessionIdBox.Text.Trim();

        _ = Task.Run(() => _apiClient.StreamEventsAsync(
            sessionId,
            sse =>
            {
                var snapshot = AnalysisClient.TryParseSnapshotFromSse(sse);
                if (snapshot is not null)
                {
                    _overlay.UpdateAnalysis(snapshot, selected.Title, sse.EventName);
                }
            },
            err => AppendLog(err),
            ct), ct);

        _ = Task.Run(() => _captureService.RunCaptureLoopAsync(
            selected.Handle,
            _apiClient,
            _throttler,
            () => string.IsNullOrWhiteSpace(_sessionIdBox.Text) ? null : _sessionIdBox.Text.Trim(),
            resp =>
            {
                if (!string.IsNullOrWhiteSpace(resp.SessionId) && string.IsNullOrWhiteSpace(_sessionIdBox.Text))
                {
                    BeginInvoke(() => _sessionIdBox.Text = resp.SessionId);
                }

                if (resp.Analysis is not null)
                {
                    _overlay.UpdateAnalysis(resp.Analysis, resp.EffectiveTable?.EffectiveTableName ?? selected.Title, resp.State);
                }
            },
            err => AppendLog($"Capture/API: {err}"),
            ct), ct);

        AppendLog($"Đang quan sát cửa sổ: {selected.Title} @ {_throttler.TargetFps:F1} FPS");
    }

    private void StopObservation()
    {
        if (_runCts is not null)
        {
            _runCts.Cancel();
            _runCts.Dispose();
            _runCts = null;
        }

        _apiClient?.Dispose();
        _apiClient = null;
        _startStopBtn.Text = "Bắt đầu quan sát";
        _startStopBtn.BackColor = Color.FromArgb(22, 163, 74);
        AppendLog("Đã dừng quan sát.");
    }

    private void OpenDashboard()
    {
        try
        {
            var url = _serverUrlBox.Text.Trim();
            Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
        }
        catch (Exception ex)
        {
            AppendLog($"Không mở được trình duyệt: {ex.Message}");
        }
    }

    private void AppendLog(string message)
    {
        if (InvokeRequired)
        {
            BeginInvoke(() => AppendLog(message));
            return;
        }

        _logBox.Items.Insert(0, $"[{DateTime.Now:HH:mm:ss}] {message}");
        while (_logBox.Items.Count > 100)
        {
            _logBox.Items.RemoveAt(_logBox.Items.Count - 1);
        }
    }
}
