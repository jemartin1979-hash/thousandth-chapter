import ExpoModulesCore
import Vision
import ImageIO
import Foundation

public class TTCScreenshotOCRModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TTCScreenshotOCR")
    AsyncFunction("recognize") { (source: String) -> [[String: Any]] in
      guard let url = URL(string: source), url.isFileURL,
        let image = CGImageSourceCreateWithURL(url as CFURL, nil),
        let properties = CGImageSourceCopyPropertiesAtIndex(image, 0, nil) as? [CFString: Any],
        let width = properties[kCGImagePropertyPixelWidth] as? NSNumber,
        let height = properties[kCGImagePropertyPixelHeight] as? NSNumber,
        width.doubleValue > 0, height.doubleValue > 0,
        width.doubleValue * height.doubleValue <= 24_000_000
      else { return [] }
      let raw = (properties[kCGImagePropertyOrientation] as? NSNumber)?.uint32Value ?? 1
      let orientation = CGImagePropertyOrientation(rawValue: raw) ?? .up
      let request = VNRecognizeTextRequest()
      request.recognitionLevel = .accurate
      request.usesLanguageCorrection = false
      request.recognitionLanguages = ["en-US"]
      try VNImageRequestHandler(url: url, orientation: orientation, options: [:]).perform([request])
      return (request.results ?? []).prefix(400).compactMap { result in
        guard let text = result.topCandidates(1).first?.string else { return nil }
        let box = result.boundingBox
        return ["text": String(text.prefix(180)), "left": Double(box.minX),
          "top": Double(1-box.maxY), "right": Double(box.maxX), "bottom": Double(1-box.minY)]
      }
    }
  }
}
