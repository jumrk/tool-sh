import Foundation
#if canImport(CoreGraphics)
import CoreGraphics
#endif

public enum BaccaratOutcome: String, Codable, Sendable, CaseIterable {
    case banker = "B"
    case player = "P"
    case tie = "T"

    public var vietnameseLabel: String {
        switch self {
        case .banker: return "Nhà Cái (B)"
        case .player: return "Nhà Con (P)"
        case .tie: return "Hòa (T)"
        }
    }
}

public struct RoadmapGridCell: Codable, Sendable, Equatable {
    public let row: Int
    public let col: Int
    public let outcome: BaccaratOutcome?
    public let confidence: Double

    public init(row: Int, col: Int, outcome: BaccaratOutcome?, confidence: Double) {
        self.row = row
        self.col = col
        self.outcome = outcome
        self.confidence = confidence
    }
}

public struct VisualRoadmapAnalysis: Sendable, Equatable {
    public let beadPlateCells: [RoadmapGridCell]
    public let recentSequence: [BaccaratOutcome]
    public let bankerCount: Int
    public let playerCount: Int
    public let tieCount: Int
    public let detectedTotalFromGrid: Int
    public let hasRoadmapChanged: Bool
    public let roadmapDelta: Double
    public let confidence: Double

    public init(
        beadPlateCells: [RoadmapGridCell],
        recentSequence: [BaccaratOutcome],
        bankerCount: Int,
        playerCount: Int,
        tieCount: Int,
        detectedTotalFromGrid: Int,
        hasRoadmapChanged: Bool,
        roadmapDelta: Double,
        confidence: Double
    ) {
        self.beadPlateCells = beadPlateCells
        self.recentSequence = recentSequence
        self.bankerCount = bankerCount
        self.playerCount = playerCount
        self.tieCount = tieCount
        self.detectedTotalFromGrid = detectedTotalFromGrid
        self.hasRoadmapChanged = hasRoadmapChanged
        self.roadmapDelta = roadmapDelta
        self.confidence = confidence
    }
}

/// On-device CoreGraphics Baccarat Bead Plate & Big Road strip analyzer (APPLICATION_EXTENSION_API_ONLY=YES safe).
/// Scans the bottom roadmap strip (y: 64%..96%, x: 2%..98%) to classify Red (B), Blue (P), and Green (T)
/// cells and detect newly landed hands via visual roadmap cell changes.
public final class OnDeviceBaccaratVisionAnalyzer: @unchecked Sendable {
    private var previousCellStates: [BaccaratOutcome?] = []
    private var previousSignature: [(r: Double, g: Double, b: Double)] = []
    private let lock = NSLock()

    public init() {}

    public func reset() {
        lock.lock()
        previousCellStates.removeAll()
        previousSignature.removeAll()
        lock.unlock()
    }

    public static func classifyCellColor(r: Double, g: Double, b: Double) -> (outcome: BaccaratOutcome?, confidence: Double) {
        let maxC = max(r, g, b)
        let minC = min(r, g, b)
        let delta = maxC - minC
        let saturation = maxC > 0 ? delta / maxC : 0

        // Neutral dark/white/beige background -> empty roadmap cell
        if saturation < 0.22 || maxC < 0.18 {
            return (nil, 0.0)
        }

        // Red dominant -> Banker ('B')
        if r > g * 1.35 && r > b * 1.35 {
            let conf = min(0.98, 0.55 + (r - max(g, b)) * 0.6)
            return (.banker, conf)
        }
        // Blue dominant -> Player ('P')
        if b > r * 1.30 && b > g * 1.15 {
            let conf = min(0.98, 0.55 + (b - max(r, g)) * 0.6)
            return (.player, conf)
        }
        // Green dominant -> Tie ('T')
        if g > r * 1.25 && g > b * 1.20 {
            let conf = min(0.96, 0.55 + (g - max(r, b)) * 0.6)
            return (.tie, conf)
        }
        return (nil, 0.0)
    }

    #if canImport(CoreGraphics)
    public func analyze(cgImage: CGImage, cols: Int = 8, rows: Int = 6) -> VisualRoadmapAnalysis? {
        let imgW = cgImage.width
        let imgH = cgImage.height
        guard imgW >= 60, imgH >= 60, cols >= 4, rows == 6 else {
            return nil
        }

        // Bottom left Bead Plate region (x: 2%..46%, y: 65%..95%)
        let cropX = max(0, Int((Double(imgW) * 0.02).rounded(.down)))
        let cropY = max(0, Int((Double(imgH) * 0.65).rounded(.down)))
        let cropW = max(cols * 4, min(imgW - cropX, Int((Double(imgW) * 0.44).rounded())))
        let cropH = max(rows * 4, min(imgH - cropY, Int((Double(imgH) * 0.30).rounded())))

        guard let cropped = cgImage.cropping(to: CGRect(x: cropX, y: cropY, width: cropW, height: cropH)) else {
            return nil
        }

        let sampleW = cols * 16
        let sampleH = rows * 16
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
        var cells: [RoadmapGridCell] = []
        var sequence: [BaccaratOutcome] = []
        var bCount = 0
        var pCount = 0
        var tCount = 0
        var confSum = 0.0
        var signature: [(r: Double, g: Double, b: Double)] = []
        var cellStates: [BaccaratOutcome?] = []

        // Bead Plate fills top-to-bottom per column (col 0 rows 0..5, then col 1 rows 0..5)
        for c in 0..<cols {
            for r in 0..<rows {
                let padX = max(1, cellW / 5)
                let padY = max(1, cellH / 5)
                let x0 = c * cellW + padX
                let x1 = min(sampleW, (c + 1) * cellW - padX)
                let y0 = r * cellH + padY
                let y1 = min(sampleH, (r + 1) * cellH - padY)

                var sumR = 0.0
                var sumG = 0.0
                var sumB = 0.0
                var count = 0

                for py in y0..<y1 {
                    let rowOffset = py * bytesPerRow
                    for px in x0..<x1 {
                        let idx = rowOffset + px * bytesPerPixel
                        sumR += Double(rgba[idx]) / 255.0
                        sumG += Double(rgba[idx + 1]) / 255.0
                        sumB += Double(rgba[idx + 2]) / 255.0
                        count += 1
                    }
                }

                let denom = Double(max(1, count))
                let meanR = sumR / denom
                let meanG = sumG / denom
                let meanB = sumB / denom
                let (outcome, conf) = Self.classifyCellColor(r: meanR, g: meanG, b: meanB)

                cells.append(RoadmapGridCell(row: r, col: c, outcome: outcome, confidence: conf))
                cellStates.append(outcome)
                signature.append((meanR, meanG, meanB))

                if let outcome {
                    sequence.append(outcome)
                    confSum += conf
                    switch outcome {
                    case .banker: bCount += 1
                    case .player: pCount += 1
                    case .tie: tCount += 1
                    }
                }
            }
        }

        let (changed, delta) = updateAndCheckChange(cellStates: cellStates, signature: signature)
        let total = bCount + pCount + tCount
        let avgConf = total > 0 ? confSum / Double(total) : 0.0

        return VisualRoadmapAnalysis(
            beadPlateCells: cells,
            recentSequence: sequence,
            bankerCount: bCount,
            playerCount: pCount,
            tieCount: tCount,
            detectedTotalFromGrid: total,
            hasRoadmapChanged: changed,
            roadmapDelta: delta,
            confidence: avgConf
        )
    }

    private func updateAndCheckChange(
        cellStates: [BaccaratOutcome?],
        signature: [(r: Double, g: Double, b: Double)]
    ) -> (changed: Bool, delta: Double) {
        lock.lock()
        defer { lock.unlock() }

        defer {
            previousCellStates = cellStates
            previousSignature = signature
        }

        guard previousCellStates.count == cellStates.count,
              previousSignature.count == signature.count,
              !signature.isEmpty else {
            return (false, 0.0)
        }

        var cellChanges = 0
        for i in 0..<cellStates.count where cellStates[i] != previousCellStates[i] {
            cellChanges += 1
        }

        var rgbDiff = 0.0
        for i in 0..<signature.count {
            let a = previousSignature[i]
            let b = signature[i]
            rgbDiff += (abs(a.r - b.r) + abs(a.g - b.g) + abs(a.b - b.b)) / 3.0
        }
        let meanDelta = rgbDiff / Double(signature.count)
        let changed = cellChanges >= 1 || meanDelta >= 0.05
        return (changed, meanDelta)
    }
    #endif
}
