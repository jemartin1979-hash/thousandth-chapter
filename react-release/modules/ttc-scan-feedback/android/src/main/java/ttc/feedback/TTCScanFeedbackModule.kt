package ttc.feedback

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class TTCScanFeedbackModule : Module() {
  private val tones = ScanPlayer()
  override fun definition() = ModuleDefinition {
    Name("TTCScanFeedback")
    AsyncFunction("play") { valid: Boolean ->
      val context = appContext.reactContext ?: return@AsyncFunction
      tones.play(context, if (valid) R.raw.ttc_success else R.raw.ttc_invalid)
    }
    OnDestroy { tones.close() }
  }
}
