package ttc.ocr

import android.graphics.BitmapFactory
import android.net.Uri
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class TTCScreenshotOCRModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("TTCScreenshotOCR")
    AsyncFunction("recognize") { source: String, promise: Promise ->
      try {
        val context = appContext.reactContext ?: error("No application context")
        val uri = Uri.parse(source)
        require(uri.scheme == "file" || uri.scheme == "content")
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        require(bounds.outWidth > 0 && bounds.outHeight > 0 &&
          bounds.outWidth.toLong() * bounds.outHeight <= 24_000_000)
        val image = InputImage.fromFilePath(context, uri)
        val width = if (image.rotationDegrees % 180 == 0) image.width else image.height
        val height = if (image.rotationDegrees % 180 == 0) image.height else image.width
        val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
        recognizer.process(image).addOnSuccessListener { result ->
          val lines = result.textBlocks.flatMap { it.lines }.take(400).mapNotNull { line ->
            val b = line.boundingBox ?: return@mapNotNull null
            mapOf("text" to line.text.take(180),
              "left" to (b.left.toDouble()/width).coerceIn(0.0,1.0),
              "top" to (b.top.toDouble()/height).coerceIn(0.0,1.0),
              "right" to (b.right.toDouble()/width).coerceIn(0.0,1.0),
              "bottom" to (b.bottom.toDouble()/height).coerceIn(0.0,1.0))
          }
          promise.resolve(lines)
        }.addOnFailureListener { promise.reject("OCR_FAILED", "Unable to recognize selected screenshot.", null) }
          .addOnCompleteListener { recognizer.close() }
      } catch (e: Exception) {
        promise.reject("OCR_FAILED", "Unable to recognize selected screenshot.", null)
      }
    }
  }
}
