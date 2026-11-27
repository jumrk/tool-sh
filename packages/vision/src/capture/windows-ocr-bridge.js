import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const EXCLUDED_TITLE_PATTERNS = [
  /slot\s*intel/i,
  /trợ\s*lý\s*ai\s*slot/i,
  /floating\s*overlay/i,
  /^program manager$/i,
  /^windows input experience$/i,
  /^microsoft text input application$/i,
];

const GAME_KEYWORD_WEIGHTS = [
  { pattern: /đường\s*mạt\s*chược|duong\s*mat\s*chuoc|mahjong\s*ways/i, weight: 60 },
  { pattern: /gates\s*of\s*olympus|pp-gates/i, weight: 60 },
  { pattern: /super\s*ace/i, weight: 60 },
  { pattern: /\b(shbet|navigation|nổ\s*hũ|no\s*hu|casino|slot)\b/i, weight: 45 },
  { pattern: /\b(pg\s*soft|pg|jili|pragmatic|pp)\b/i, weight: 30 },
  { pattern: /\b(chrome|edge|microsoft\s*edge|firefox|brave|opera|cốc\s*cốc|coccoc)\b/i, weight: 20 },
];

/**
 * Score a window title for likelihood of being a live browser/slot game window.
 * Returns -1 if the window should be excluded (e.g. our own Slot Intel UI/overlay).
 * @param {string} title
 * @returns {number}
 */
export function scoreWindowTitle(title) {
  const clean = String(title ?? '').trim();
  if (!clean) return -1;
  for (const pat of EXCLUDED_TITLE_PATTERNS) {
    if (pat.test(clean)) return -1;
  }
  let score = 5;
  for (const { pattern, weight } of GAME_KEYWORD_WEIGHTS) {
    if (pattern.test(clean)) {
      score += weight;
    }
  }
  return score;
}

function encodePowerShellCommand(script) {
  return Buffer.from(script, 'utf16le').toString('base64');
}

/**
 * Windows 10/11 screen-capture + built-in Windows.Media.Ocr bridge via PowerShell/WinRT.
 * Strictly observation-only (uses EnumWindows, PrintWindow/CopyFromScreen, Windows.Media.Ocr).
 */
export class WindowsOcrBridge {
  /**
   * @param {{
   *   execFileFn?: Function,
   *   platform?: string,
   *   timeoutMs?: number,
   *   ocrLanguage?: string
   * }} [options]
   */
  constructor(options = {}) {
    this.execFileFn = options.execFileFn ?? execFileAsync;
    this.platform = options.platform ?? process.platform;
    this.timeoutMs = options.timeoutMs ?? 8000;
    this.ocrLanguage = options.ocrLanguage ?? 'en-US';
  }

  /**
   * PowerShell script that enumerates visible non-minimized top-level windows with bounds.
   */
  static buildListWindowsScript() {
    return `
$ErrorActionPreference = 'Stop'
Add-Type @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public class WinEnum {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

  public static List<object> GetWindows() {
    var list = new List<object>();
    EnumWindows((hWnd, lParam) => {
      if (!IsWindowVisible(hWnd) || IsIconic(hWnd)) return true;
      int len = GetWindowTextLength(hWnd);
      if (len <= 0) return true;
      var sb = new StringBuilder(len + 1);
      GetWindowText(hWnd, sb, sb.Capacity);
      string title = sb.ToString().Trim();
      if (string.IsNullOrEmpty(title)) return true;
      RECT r;
      if (!GetWindowRect(hWnd, out r)) return true;
      int w = r.Right - r.Left;
      int h = r.Bottom - r.Top;
      if (w < 200 || h < 150) return true;
      list.Add(new { hwnd = hWnd.ToInt64().ToString(), title = title, x = r.Left, y = r.Top, width = w, height = h });
      return true;
    }, IntPtr.Zero);
    return list;
  }
}
"@
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$wins = [WinEnum]::GetWindows()
ConvertTo-Json -InputObject @($wins) -Compress
`.trim();
  }

  /**
   * PowerShell script that captures a target window (by HWND or title substring) as PNG
   * using PrintWindow(PW_RENDERFULLCONTENT) with Graphics.CopyFromScreen fallback,
   * and runs Windows.Media.Ocr returning `{ ok, hwnd, windowTitle, width, height, frameBase64, ocrLines }`.
   * @param {string|number} [hwndOrTitle]
   * @param {string} [ocrLanguage]
   */
  static buildCaptureAndOcrScript(hwndOrTitle = '', ocrLanguage = 'en-US') {
    const rawTarget = String(hwndOrTitle ?? '').trim();
    const isNumericHwnd = /^\d+$/.test(rawTarget);
    const escapedTarget = rawTarget.replace(/'/g, "''");
    const escapedLang = String(ocrLanguage ?? 'en-US').replace(/'/g, "''");

    return `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Runtime.WindowsRuntime

Add-Type @"
using System;
using System.Text;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public class WinCapOcr {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hWnd, IntPtr hdcBlt, uint nFlags);

  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

  public static IntPtr FindTarget(string target, bool isHwnd, out string foundTitle, out RECT outRect) {
    IntPtr found = IntPtr.Zero;
    string fTitle = "";
    RECT fRect = new RECT();
    EnumWindows((hWnd, lParam) => {
      if (!IsWindowVisible(hWnd) || IsIconic(hWnd)) return true;
      int len = GetWindowTextLength(hWnd);
      if (len <= 0) return true;
      var sb = new StringBuilder(len + 1);
      GetWindowText(hWnd, sb, sb.Capacity);
      string title = sb.ToString().Trim();
      if (string.IsNullOrEmpty(title)) return true;
      RECT r;
      if (!GetWindowRect(hWnd, out r)) return true;
      if ((r.Right - r.Left) < 200 || (r.Bottom - r.Top) < 150) return true;
      if (isHwnd) {
        if (hWnd.ToInt64().ToString() == target) {
          found = hWnd; fTitle = title; fRect = r; return false;
        }
      } else if (string.IsNullOrEmpty(target) || title.IndexOf(target, StringComparison.OrdinalIgnoreCase) >= 0) {
        if (title.IndexOf("Slot Intel", StringComparison.OrdinalIgnoreCase) < 0) {
          found = hWnd; fTitle = title; fRect = r; return false;
        }
      }
      return true;
    }, IntPtr.Zero);
    foundTitle = fTitle;
    outRect = fRect;
    return found;
  }

  public static Bitmap CaptureBitmap(IntPtr hWnd, RECT r) {
    int w = Math.Max(1, r.Right - r.Left);
    int h = Math.Max(1, r.Bottom - r.Top);
    var bmp = new Bitmap(w, h, PixelFormat.Format32bppArgb);
    using (var g = Graphics.FromImage(bmp)) {
      IntPtr hdc = g.GetHdc();
      bool ok = false;
      try {
        ok = PrintWindow(hWnd, hdc, 2);
        if (!ok) ok = PrintWindow(hWnd, hdc, 0);
      } finally {
        g.ReleaseHdc(hdc);
      }
      if (!ok) {
        g.CopyFromScreen(r.Left, r.Top, 0, 0, new Size(w, h), CopyPixelOperation.SourceCopy);
      }
    }
    return bmp;
  }
}
"@

$foundTitle = ""
$rect = New-Object WinCapOcr+RECT
$hwnd = [WinCapOcr]::FindTarget('${escapedTarget}', $${isNumericHwnd ? 'true' : 'false'}, [ref]$foundTitle, [ref]$rect)
if ($hwnd -eq [IntPtr]::Zero) {
  ConvertTo-Json -InputObject @{ ok = $false; error = "Target window not found" } -Compress
  exit 0
}

$bmp = [WinCapOcr]::CaptureBitmap($hwnd, $rect)
$ms = New-Object System.IO.MemoryStream
$bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
$pngBytes = $ms.ToArray()
$b64 = [Convert]::ToBase64String($pngBytes)
$w = $bmp.Width
$h = $bmp.Height
$bmp.Dispose()

# WinRT Windows.Media.Ocr
$null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Media.Ocr, ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrResult, Windows.Media.Ocr, ContentType=WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType=WindowsRuntime]

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
})[0]

function Await-WinRT($op, $resultType) {
  $m = $asTaskGeneric.MakeGenericMethod($resultType)
  $t = $m.Invoke($null, @($op))
  $t.Wait(-1) | Out-Null
  return $t.Result
}

$ras = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
$netStream = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForWrite($ras)
$netStream.Write($pngBytes, 0, $pngBytes.Length)
$netStream.Flush()
$ras.Seek(0) | Out-Null

$decoder = Await-WinRT ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($ras)) ([Windows.Graphics.Imaging.BitmapDecoder])
$swBmp = Await-WinRT ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])

$lang = New-Object Windows.Globalization.Language('${escapedLang}')
$ocrEngine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
if (-not $ocrEngine) {
  $ocrEngine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
}

$ocrLines = @()
if ($ocrEngine) {
  $ocrRes = Await-WinRT ($ocrEngine.RecognizeAsync($swBmp)) ([Windows.Media.Ocr.OcrResult])
  foreach ($line in $ocrRes.Lines) {
    $minX = 1e9; $minY = 1e9; $maxX = 0; $maxY = 0
    foreach ($word in $line.Words) {
      $r = $word.BoundingRect
      if ($r.X -lt $minX) { $minX = $r.X }
      if ($r.Y -lt $minY) { $minY = $r.Y }
      if (($r.X + $r.Width) -gt $maxX) { $maxX = $r.X + $r.Width }
      if (($r.Y + $r.Height) -gt $maxY) { $maxY = $r.Y + $r.Height }
    }
    if ($maxX -gt $minX) {
      $ocrLines += @{
        text = $line.Text
        x = [Math]::Round($minX)
        y = [Math]::Round($minY)
        width = [Math]::Round($maxX - $minX)
        height = [Math]::Round($maxY - $minY)
      }
    }
  }
}

$swBmp.Dispose()
$ras.Dispose()
$ms.Dispose()

ConvertTo-Json -InputObject @{
  ok = $true
  hwnd = $hwnd.ToInt64().ToString()
  windowTitle = $foundTitle
  width = $w
  height = $h
  frameBase64 = $b64
  ocrLines = @($ocrLines)
} -Compress -Depth 4
`.trim();
  }

  /**
   * List visible candidate browser/game windows sorted by relevance score.
   * @returns {Promise<Array<{ hwnd: string, title: string, width: number, height: number, x: number, y: number, score: number }>>}
   */
  async listCandidateWindows() {
    if (this.platform !== 'win32' && this.execFileFn === execFileAsync) {
      return [];
    }
    const script = WindowsOcrBridge.buildListWindowsScript();
    const encoded = encodePowerShellCommand(script);
    const { stdout } = await this.execFileFn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { timeout: this.timeoutMs, maxBuffer: 8 * 1024 * 1024 }
    );
    const trimmed = String(stdout ?? '').trim();
    if (!trimmed) return [];
    const parsed = JSON.parse(trimmed);
    const rows = Array.isArray(parsed) ? parsed : [parsed];

    return rows
      .map((w) => ({
        hwnd: String(w.hwnd ?? ''),
        title: String(w.title ?? ''),
        x: Number(w.x ?? 0),
        y: Number(w.y ?? 0),
        width: Number(w.width ?? 0),
        height: Number(w.height ?? 0),
        score: scoreWindowTitle(w.title),
      }))
      .filter((w) => w.score >= 0 && w.width >= 200 && w.height >= 150)
      .sort((a, b) => b.score - a.score);
  }

  /**
   * Capture a window PNG frame and run Windows.Media.Ocr on it.
   * @param {string|number} [hwndOrTitle]
   * @returns {Promise<{
   *   hwnd: string,
   *   windowTitle: string,
   *   width: number,
   *   height: number,
   *   frameBuffer: Buffer,
   *   frameBase64: string,
   *   ocrLines: Array<{ text: string, x: number, y: number, width: number, height: number }>
   * } | null>}
   */
  async captureWindowWithOcr(hwndOrTitle = '') {
    if (this.platform !== 'win32' && this.execFileFn === execFileAsync) {
      return null;
    }

    let target = hwndOrTitle;
    if (!target) {
      const candidates = await this.listCandidateWindows();
      if (candidates.length === 0) return null;
      target = candidates[0].hwnd || candidates[0].title;
    }

    const script = WindowsOcrBridge.buildCaptureAndOcrScript(target, this.ocrLanguage);
    const encoded = encodePowerShellCommand(script);
    const { stdout } = await this.execFileFn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { timeout: this.timeoutMs, maxBuffer: 32 * 1024 * 1024 }
    );
    const trimmed = String(stdout ?? '').trim();
    if (!trimmed) return null;

    const payload = JSON.parse(trimmed);
    if (!payload?.ok || !payload.frameBase64) {
      return null;
    }

    const frameBuffer = Buffer.from(payload.frameBase64, 'base64');
    const ocrLines = Array.isArray(payload.ocrLines)
      ? payload.ocrLines.map((l) => ({
          text: String(l.text ?? '').trim(),
          x: Number(l.x ?? 0),
          y: Number(l.y ?? 0),
          width: Number(l.width ?? 0),
          height: Number(l.height ?? 0),
        })).filter((l) => l.text.length > 0)
      : [];

    return {
      hwnd: String(payload.hwnd ?? ''),
      windowTitle: String(payload.windowTitle ?? ''),
      width: Number(payload.width ?? 0),
      height: Number(payload.height ?? 0),
      frameBuffer,
      frameBase64: payload.frameBase64,
      ocrLines,
    };
  }
}

/**
 * Convenience helper to list candidate windows using default WindowsOcrBridge.
 * @param {object} [options]
 */
export async function listCandidateWindows(options = {}) {
  const bridge = new WindowsOcrBridge(options);
  return bridge.listCandidateWindows();
}

/**
 * Convenience helper to capture a window and run Windows.Media.Ocr using default WindowsOcrBridge.
 * @param {string|number} [hwndOrTitle]
 * @param {object} [options]
 */
export async function captureWindowWithOcr(hwndOrTitle = '', options = {}) {
  const bridge = new WindowsOcrBridge(options);
  return bridge.captureWindowWithOcr(hwndOrTitle);
}
