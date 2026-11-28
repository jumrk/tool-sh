import Foundation
#if canImport(CoreGraphics)
import CoreGraphics
#endif
#if canImport(CoreImage)
import CoreImage
#endif
#if canImport(Vision)
import Vision
#endif
#if canImport(CoreMedia)
import CoreMedia
#endif

public struct OcrExtractionSummary: @unchecked Sendable {
    public let ocrLines: [OcrLinePayload]
    public let detectedLines: [String]
    public let meanConfidence: Double
    public let width: Int
    public let height: Int
    #if canImport(CoreGraphics)
    public let cgImage: CGImage?
    #endif

    #if canImport(CoreGraphics)
    public init(
        ocrLines: [OcrLinePayload],
        meanConfidence: Double,
        width: Int,
        height: Int,
        cgImage: CGImage? = nil
    ) {
        self.ocrLines = ocrLines
        self.detectedLines = ocrLines.map(\.text)
        self.meanConfidence = meanConfidence
        self.width = width
        self.height = height
        self.cgImage = cgImage
    }
    #else
    public init(
        ocrLines: [OcrLinePayload],
        meanConfidence: Double,
        width: Int,
        height: Int
    ) {
        self.ocrLines = ocrLines
        self.detectedLines = ocrLines.map(\.text)
        self.meanConfidence = meanConfidence
        self.width = width
        self.height = height
    }
    #endif
}

/// Downsamples video/snapshot images within memory budgets and extracts structured OCR lines
/// via Apple's VNRecognizeTextRequest plus the downsampled CGImage for symbol vision analysis.
public final class VisionOcrAnalyzer: @unchecked Sendable {
    public let maxDimension: CGFloat

    #if canImport(CoreImage)
    private let ciContext = CIContext(options: [.useSoftwareRenderer: false])
    #endif

    public init(maxDimension: CGFloat = 960) {
        self.maxDimension = maxDimension
    }

    /// Converts normalized Vision boundingBox (origin at bottom-left) into top-left pixel coordinates.
    public static func convertBoundingBox(
        normalizedX: Double,
        normalizedY: Double,
        normalizedWidth: Double,
        normalizedHeight: Double,
        imageWidth: Int,
        imageHeight: Int
    ) -> (x: Int, y: Int, width: Int, height: Int) {
        let w = max(1, Int((normalizedWidth * Double(imageWidth)).rounded()))
        let h = max(1, Int((normalizedHeight * Double(imageHeight)).rounded()))
        let x = max(0, Int((normalizedX * Double(imageWidth)).rounded()))
        let topNormalized = 1.0 - (normalizedY + normalizedHeight)
        let y = max(0, Int((topNormalized * Double(imageHeight)).rounded()))
        return (x, y, w, h)
    }

    #if canImport(CoreGraphics)
    public func analyzeCGImage(_ cgImage: CGImage) async throws -> OcrExtractionSummary {
        var workingImage = cgImage
        #if canImport(CoreImage)
        let longestSide = CGFloat(max(cgImage.width, cgImage.height))
        if longestSide > maxDimension {
            let source = CIImage(cgImage: cgImage)
            let downsampled = downsample(image: source, maxDimension: maxDimension)
            if let resized = ciContext.createCGImage(downsampled, from: downsampled.extent) {
                workingImage = resized
            }
        }
        #endif

        let (ocrLines, confidence) = try await recognizeText(in: workingImage)
        return OcrExtractionSummary(
            ocrLines: ocrLines,
            meanConfidence: confidence,
            width: workingImage.width,
            height: workingImage.height,
            cgImage: workingImage
        )
    }
    #endif

    #if canImport(CoreImage) && canImport(CoreMedia)
    public func analyzeVideoSampleBuffer(_ sampleBuffer: CMSampleBuffer) async throws -> OcrExtractionSummary? {
        guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else {
            return nil
        }

        let sourceImage = CIImage(cvPixelBuffer: pixelBuffer)
        let downsampled = downsample(image: sourceImage, maxDimension: maxDimension)
        guard let cgImage = ciContext.createCGImage(downsampled, from: downsampled.extent) else {
            return nil
        }

        let (ocrLines, confidence) = try await recognizeText(in: cgImage)
        return OcrExtractionSummary(
            ocrLines: ocrLines,
            meanConfidence: confidence,
            width: cgImage.width,
            height: cgImage.height,
            cgImage: cgImage
        )
    }

    private func downsample(image: CIImage, maxDimension: CGFloat) -> CIImage {
        let extent = image.extent
        let longestSide = max(extent.width, extent.height)
        guard longestSide > maxDimension, longestSide > 0 else {
            return image
        }
        let scale = maxDimension / longestSide
        guard let filter = CIFilter(name: "CILanczosScaleTransform") else {
            return image
        }
        filter.setValue(image, forKey: kCIInputImageKey)
        filter.setValue(scale, forKey: kCIInputScaleKey)
        filter.setValue(1.0, forKey: kCIInputAspectRatioKey)
        return filter.outputImage ?? image
    }
    #endif

    #if canImport(CoreGraphics)
    private func recognizeText(in cgImage: CGImage) async throws -> ([OcrLinePayload], Double) {
        #if canImport(Vision)
        let imgWidth = cgImage.width
        let imgHeight = cgImage.height

        return try await withCheckedThrowingContinuation { continuation in
            let request = VNRecognizeTextRequest { req, error in
                if let error {
                    continuation.resume(throwing: error)
                    return
                }
                let observations = req.results as? [VNRecognizedTextObservation] ?? []
                var items: [OcrLinePayload] = []
                var totalConfidence: Double = 0

                for obs in observations {
                    guard let top = obs.topCandidates(1).first else { continue }
                    let box = obs.boundingBox
                    let rect = Self.convertBoundingBox(
                        normalizedX: Double(box.origin.x),
                        normalizedY: Double(box.origin.y),
                        normalizedWidth: Double(box.size.width),
                        normalizedHeight: Double(box.size.height),
                        imageWidth: imgWidth,
                        imageHeight: imgHeight
                    )
                    items.append(OcrLinePayload(
                        text: top.string,
                        x: rect.x,
                        y: rect.y,
                        width: rect.width,
                        height: rect.height
                    ))
                    totalConfidence += Double(top.confidence)
                }

                let mean = items.isEmpty ? 0.0 : totalConfidence / Double(items.count)
                continuation.resume(returning: (items, mean))
            }

            request.recognitionLevel = .accurate
            if let supported = try? request.supportedRecognitionLanguages() {
                let preferred = ["vi-VN", "en-US"].filter { supported.contains($0) }
                if !preferred.isEmpty {
                    request.recognitionLanguages = preferred
                }
            }
            request.usesLanguageCorrection = false

            let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
            do {
                try handler.perform([request])
            } catch {
                continuation.resume(throwing: error)
            }
        }
        #else
        return ([], 0.0)
        #endif
    }
    #endif
}
