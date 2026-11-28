import Foundation
#if canImport(CoreGraphics)
import CoreGraphics
#endif

public struct VisualSymbolCell: Codable, Sendable, Equatable {
    public let row: Int
    public let col: Int
    public let symbol: String
    public let colorHex: String
    public let contrast: Double
    public let meanR: Double
    public let meanG: Double
    public let meanB: Double

    public init(
        row: Int,
        col: Int,
        symbol: String,
        colorHex: String,
        contrast: Double,
        meanR: Double,
        meanG: Double,
        meanB: Double
    ) {
        self.row = row
        self.col = col
        self.symbol = symbol
        self.colorHex = colorHex
        self.contrast = contrast
        self.meanR = meanR
        self.meanG = meanG
        self.meanB = meanB
    }
}

public struct VisualGridAnalysis: Sendable, Equatable {
    public let cols: Int
    public let rows: Int
    public let cells: [VisualSymbolCell]
    public let symbolCounts: [String: Int]
    public let symbolColors: [String: String]
    public let hasReelMotion: Bool
    public let motionDelta: Double

    public init(
        cols: Int,
        rows: Int,
        cells: [VisualSymbolCell],
        symbolCounts: [String: Int],
        symbolColors: [String: String],
        hasReelMotion: Bool,
        motionDelta: Double
    ) {
        self.cols = cols
        self.rows = rows
        self.cells = cells
        self.symbolCounts = symbolCounts
        self.symbolColors = symbolColors
        self.hasReelMotion = hasReelMotion
        self.motionDelta = motionDelta
    }
}

/// On-device CoreGraphics visual reel-grid analyzer (extension-safe under APPLICATION_EXTENSION_API_ONLY=YES).
/// Crops the central reel region (x: 8%..92%, y: 18%..75%), divides into a 5x3 or 5x4 grid,
/// classifies cells by HSV/RGB cluster & luminance contrast, and measures frame-to-frame reel motion.
public final class OnDeviceSymbolVisionAnalyzer: @unchecked Sendable {
    private var previousSignature: [(r: Double, g: Double, b: Double)] = []
    private let lock = NSLock()

    public init() {}

    public func reset() {
        lock.lock()
        previousSignature.removeAll()
        lock.unlock()
    }

    public static func classifyColor(r: Double, g: Double, b: Double, contrast: Double) -> (symbol: String, hex: String) {
        let maxC = max(r, g, b)
        let minC = min(r, g, b)
        let delta = maxC - minC
        let saturation = maxC > 0 ? delta / maxC : 0
        let value = maxC

        if saturation < 0.20 || (value > 0.72 && saturation < 0.30) || contrast > 0.34 && saturation < 0.28 {
            return ("IMG-Ngọc", "#E2E8F0")
        }

        var hue: Double = 0
        if delta > 0.0001 {
            if maxC == r {
                hue = 60.0 * (((g - b) / delta).truncatingRemainder(dividingBy: 6.0))
            } else if maxC == g {
                hue = 60.0 * (((b - r) / delta) + 2.0)
            } else {
                hue = 60.0 * (((r - g) / delta) + 4.0)
            }
        }
        if hue < 0 { hue += 360.0 }

        switch hue {
        case 35..<72:
            return ("IMG-Vàng", "#FACC15")
        case 72..<165:
            return ("IMG-XanhLá", "#22C55E")
        case 165..<255:
            return ("IMG-XanhDương", "#3B82F6")
        case 255..<320:
            return ("IMG-Tím", "#A855F7")
        default:
            if hue >= 20 && hue < 35 && g > b * 1.4 {
                return ("IMG-Vàng", "#FACC15")
            }
            return ("IMG-Đỏ", "#EF4444")
        }
    }

    #if canImport(CoreGraphics)
    public func analyze(cgImage: CGImage, cols: Int = 5, rows: Int = 3) -> VisualGridAnalysis? {
        let imgW = cgImage.width
        let imgH = cgImage.height
        guard imgW >= 40, imgH >= 40, cols >= 3, rows >= 2 else {
            return nil
        }

        let cropX = max(0, Int((Double(imgW) * 0.08).rounded(.down)))
        let cropY = max(0, Int((Double(imgH) * 0.18).rounded(.down)))
        let cropW = max(cols * 4, min(imgW - cropX, Int((Double(imgW) * 0.84).rounded())))
        let cropH = max(rows * 4, min(imgH - cropY, Int((Double(imgH) * 0.57).rounded())))

        guard let cropped = cgImage.cropping(to: CGRect(x: cropX, y: cropY, width: cropW, height: cropH)) else {
            return nil
        }

        // Downsample the cropped reel region to a deterministic fixed raster (e.g., 150x90) for fast, low-memory analysis.
        let sampleW = cols * 24
        let sampleH = rows * 24
        let bytesPerPixel = 4
        let bytesPerRow = sampleW * bytesPerPixel
        var rgba = [UInt8](repeating: 0, count: sampleH * bytesPerRow)

        let colorSpace = CGColorSpaceCreateDeviceRGB()
        let bitmapInfo = CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue

        guard let ctx = CGContext(
            data: &rgba,
            width: sampleW,
            height: sampleH,
            bitsPerComponent: 8,
            bytesPerRow: bytesPerRow,
            space: colorSpace,
            bitmapInfo: bitmapInfo
        ) else {
            return nil
        }

        ctx.interpolationQuality = .low
        ctx.draw(cropped, in: CGRect(x: 0, y: 0, width: sampleW, height: sampleH))

        let cellW = sampleW / cols
        let cellH = sampleH / rows
        var cells: [VisualSymbolCell] = []
        var counts: [String: Int] = [:]
        var colors: [String: String] = [:]
        var signature: [(r: Double, g: Double, b: Double)] = []

        for r in 0..<rows {
            for c in 0..<cols {
                // Sample inner 60% of each cell to avoid reel border lines.
                let padX = max(1, cellW / 5)
                let padY = max(1, cellH / 5)
                let x0 = c * cellW + padX
                let x1 = min(sampleW, (c + 1) * cellW - padX)
                let y0 = r * cellH + padY
                let y1 = min(sampleH, (r + 1) * cellH - padY)

                var sumR = 0.0
                var sumG = 0.0
                var sumB = 0.0
                var minLum = 1.0
                var maxLum = 0.0
                var pixelCount = 0

                for py in y0..<y1 {
                    let rowOffset = py * bytesPerRow
                    for px in x0..<x1 {
                        let idx = rowOffset + px * bytesPerPixel
                        let rv = Double(rgba[idx]) / 255.0
                        let gv = Double(rgba[idx + 1]) / 255.0
                        let bv = Double(rgba[idx + 2]) / 255.0
                        sumR += rv
                        sumG += gv
                        sumB += bv
                        let lum = 0.299 * rv + 0.587 * gv + 0.114 * bv
                        minLum = min(minLum, lum)
                        maxLum = max(maxLum, lum)
                        pixelCount += 1
                    }
                }

                let denom = Double(max(1, pixelCount))
                let meanR = sumR / denom
                let meanG = sumG / denom
                let meanB = sumB / denom
                let contrast = max(0.0, maxLum - minLum)

                let classified = Self.classifyColor(r: meanR, g: meanG, b: meanB, contrast: contrast)
                cells.append(VisualSymbolCell(
                    row: r,
                    col: c,
                    symbol: classified.symbol,
                    colorHex: classified.hex,
                    contrast: contrast,
                    meanR: meanR,
                    meanG: meanG,
                    meanB: meanB
                ))
                counts[classified.symbol, default: 0] += 1
                colors[classified.symbol] = classified.hex
                signature.append((meanR, meanG, meanB))
            }
        }

        let motionDelta = computeAndUpdateMotionDelta(signature: signature)
        let hasReelMotion = motionDelta >= 0.08

        return VisualGridAnalysis(
            cols: cols,
            rows: rows,
            cells: cells,
            symbolCounts: counts,
            symbolColors: colors,
            hasReelMotion: hasReelMotion,
            motionDelta: motionDelta
        )
    }

    private func computeAndUpdateMotionDelta(signature: [(r: Double, g: Double, b: Double)]) -> Double {
        lock.lock()
        defer { lock.unlock() }

        defer { previousSignature = signature }
        guard previousSignature.count == signature.count, !signature.isEmpty else {
            return 0.0
        }

        var diffSum = 0.0
        for i in 0..<signature.count {
            let a = previousSignature[i]
            let b = signature[i]
            diffSum += (abs(a.r - b.r) + abs(a.g - b.g) + abs(a.b - b.b)) / 3.0
        }
        return diffSum / Double(signature.count)
    }
    #endif
}
