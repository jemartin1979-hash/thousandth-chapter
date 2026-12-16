import ExpoModulesCore
import AVFoundation

public class TTCScanFeedbackModule: Module {
  private var player: AVAudioPlayer?
  public func definition() -> ModuleDefinition {
    Name("TTCScanFeedback")
    AsyncFunction("play") { (valid: Bool) in
      let name = valid ? "ttc_success" : "ttc_invalid"
      guard let url = Bundle.main.url(forResource: name, withExtension: "wav") else { return }
      self.player = try? AVAudioPlayer(contentsOf: url)
      self.player?.play()
    }.runOnQueue(.main)
  }
}
