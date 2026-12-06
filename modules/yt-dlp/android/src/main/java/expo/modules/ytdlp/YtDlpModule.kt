package expo.modules.ytdlp
import android.util.Log
import android.content.Context
import com.yausername.ffmpeg.FFmpeg
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import kotlin.concurrent.thread
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.Settings
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.cos.COSBase
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDPage
import com.tom_roush.pdfbox.pdmodel.PDPageContentStream
import com.tom_roush.pdfbox.pdmodel.PDResources
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle
import com.tom_roush.pdfbox.pdmodel.encryption.InvalidPasswordException
import com.tom_roush.pdfbox.pdmodel.graphics.form.PDFormXObject
import com.tom_roush.pdfbox.pdmodel.graphics.image.JPEGFactory
import com.tom_roush.pdfbox.pdmodel.graphics.image.PDImageXObject
import java.util.Collections
import java.util.IdentityHashMap

class YtDlpModule : Module() {
  @Volatile private var ready = false
  private val lock = Any()

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  // Unpacks Python + yt-dlp + ffmpeg on first use
  private fun ensureInit() {
    if (ready) return
    synchronized(lock) {
      if (ready) return
      YoutubeDL.getInstance().init(context)
      FFmpeg.getInstance().init(context)
      ready = true
    }
  }

    private fun describe(e: Throwable): String =
    generateSequence(e) { it.cause }
      .joinToString(" <- ") { "${it.javaClass.simpleName}: ${it.message}" }

      private val ffmpegProcesses = ConcurrentHashMap<String, Process>()
  private val cancelledFfmpeg = ConcurrentHashMap.newKeySet<String>()

  // Runs the ffmpeg binary that youtubedl-android bundles
  private fun ffmpegCommand(args: List<String>): ProcessBuilder {
    val bin = File(context.applicationInfo.nativeLibraryDir, "libffmpeg.so")
    if (!bin.exists()) throw Exception("ffmpeg binary not found")
    val packages = File(context.noBackupFilesDir, "youtubedl-android/packages")
    val libDirs = (packages.listFiles() ?: emptyArray())
      .map { File(it, "usr/lib") }
      .filter { it.isDirectory }
      .map { it.absolutePath }
    return ProcessBuilder(listOf(bin.absolutePath) + args).apply {
      environment()["LD_LIBRARY_PATH"] =
        (libDirs + context.applicationInfo.nativeLibraryDir).joinToString(":")
    }
  }
    // ---------- PDF helpers ----------
  private class PdfCancelled : Exception("cancelled")

  private val cancelledPdf = ConcurrentHashMap.newKeySet<String>()
  @Volatile private var pdfBoxReady = false

  private fun ensurePdfBox() {
    if (!pdfBoxReady) {
      PDFBoxResourceLoader.init(context)
      pdfBoxReady = true
    }
  }

  private fun checkPdfCancel(id: String) {
    if (cancelledPdf.remove(id)) throw PdfCancelled()
  }

  private fun loadPdf(path: String): PDDocument =
    try {
      PDDocument.load(File(path))
    } catch (e: InvalidPasswordException) {
      throw Exception("This PDF is password protected.")
    }

  // Re-saves one image smaller. Returns null to keep the original.
  private fun shrinkImage(doc: PDDocument, img: PDImageXObject, quality: Float, maxSide: Int): PDImageXObject? {
    return try {
      if (img.softMask != null || img.isStencil) return null // keep transparent images
      val before = img.cosObject.length
      if (before < 20_000) return null // too small to matter

      var bmp = img.image ?: return null
      val longest = max(bmp.width, bmp.height)
      if (longest > maxSide) {
        val s = maxSide.toFloat() / longest
        bmp = Bitmap.createScaledBitmap(bmp, max(1, (bmp.width * s).toInt()), max(1, (bmp.height * s).toInt()), true)
      }
      if (bmp.hasAlpha()) {
        bmp = bmp.copy(Bitmap.Config.ARGB_8888, true).apply { setHasAlpha(false) }
      }

      val out = JPEGFactory.createFromImage(doc, bmp, quality)
      if (out.cosObject.length < before) out else null
    } catch (e: Throwable) {
      null // any problem: keep the original image
    }
  }

  private fun shrinkResources(
    doc: PDDocument,
    res: PDResources?,
    quality: Float,
    maxSide: Int,
    done: MutableMap<COSBase, PDImageXObject?>,
    seen: MutableSet<COSBase>
  ) {
    if (res == null) return
    for (name in res.xObjectNames) {
      val x = try { res.getXObject(name) } catch (e: Throwable) { null } ?: continue
      val key = x.cosObject
      when (x) {
        is PDImageXObject -> {
          if (!done.containsKey(key)) done[key] = shrinkImage(doc, x, quality, maxSide)
          done[key]?.let { res.put(name, it) }
        }
        is PDFormXObject -> if (seen.add(key)) shrinkResources(doc, x.resources, quality, maxSide, done, seen)
      }
    }
  }

  override fun definition() = ModuleDefinition {
    Name("YtDlp")
            Events("onProgress", "onFfmpegProgress", "onPdfProgress")

     AsyncFunction("init") { promise: Promise ->
      thread {
        try {
          ensureInit()
          promise.resolve(null)
        } catch (e: Throwable) {
          Log.e("YtDlp", "init failed", e)
          promise.reject("INIT_FAILED", describe(e), e)
        }
      }
    }

    // Updates yt-dlp to the latest version (keeps YouTube working)
    AsyncFunction("update") { promise: Promise ->
      thread {
        try {
          ensureInit()
          val status = YoutubeDL.getInstance().updateYoutubeDL(context)
          promise.resolve(status?.name ?: "UNKNOWN")
        } catch (e: Throwable) {
          promise.reject("UPDATE_FAILED", e.message ?: "Update failed", e)
        }
      }
    }

    // Returns yt-dlp's full JSON info for a link
    AsyncFunction("getInfo") { url: String, promise: Promise ->
      thread {
        try {
          ensureInit()
          val request = YoutubeDLRequest(url).apply {
            addOption("--dump-single-json")
            addOption("--no-playlist")
            addOption("--no-warnings")
          }
          promise.resolve(YoutubeDL.getInstance().execute(request).out)
        } catch (e: Throwable) {
          promise.reject("INFO_FAILED", e.message ?: "Could not read this link", e)
        }
      }
    }

    // Downloads with the given yt-dlp args, sends progress, returns file path
    AsyncFunction("download") { url: String, args: List<String>, processId: String, promise: Promise ->
      thread {
        val dir = File(context.cacheDir, "ytdlp/$processId").apply {
          deleteRecursively()
          mkdirs()
        }
        try {
          ensureInit()
          val request = YoutubeDLRequest(url).apply {
            addOption("--no-playlist")
            addOption("--restrict-filenames")
            addOption("-o", File(dir, "%(title).60s.%(ext)s").absolutePath)
            addCommands(args)
          }
          YoutubeDL.getInstance().execute(
            request,
            processId = processId,
            callback = { progress, eta, _ ->
              sendEvent("onProgress", mapOf("id" to processId, "progress" to progress.toDouble(), "eta" to eta))
            }
          )
          val file = dir.listFiles()
            ?.filter { it.isFile && !it.name.endsWith(".part") && !it.name.endsWith(".ytdl") }
            ?.maxByOrNull { it.length() }
            ?: throw Exception("File was not created")
          promise.resolve(file.absolutePath)
        } catch (e: YoutubeDL.CanceledException) {
          dir.deleteRecursively()
          promise.reject("CANCELLED", "Download cancelled", e)
        } catch (e: Throwable) {
          dir.deleteRecursively()
          promise.reject("DOWNLOAD_FAILED", e.message ?: "Download failed", e)
        }
      }
    }

    Function("cancel") { processId: String ->
      YoutubeDL.getInstance().destroyProcessById(processId)
    }
        // Run any ffmpeg command; sends progress as "time=" seconds
    AsyncFunction("ffmpeg") { args: List<String>, processId: String, promise: Promise ->
      thread {
        try {
          ensureInit()
          val process = ffmpegCommand(listOf("-hide_banner", "-nostdin", "-y") + args)
            .redirectErrorStream(true)
            .start()
          ffmpegProcesses[processId] = process

          val lastLines = ArrayDeque<String>()
          val timeRe = Regex("time=(\\d+):(\\d+):(\\d+(?:\\.\\d+)?)")
          process.inputStream.bufferedReader().forEachLine { line ->
            lastLines.addLast(line)
            if (lastLines.size > 15) lastLines.removeFirst()
            timeRe.findAll(line).lastOrNull()?.let { m ->
              val (h, mi, s) = m.destructured
              sendEvent(
                "onFfmpegProgress",
                mapOf("id" to processId, "time" to h.toDouble() * 3600 + mi.toDouble() * 60 + s.toDouble())
              )
            }
          }

          val code = process.waitFor()
          ffmpegProcesses.remove(processId)
          when {
            cancelledFfmpeg.remove(processId) -> promise.reject("CANCELLED", "Cancelled", null)
            code == 0 -> promise.resolve(null)
            else -> promise.reject("FFMPEG_FAILED", lastLines.joinToString("\n"), null)
          }
        } catch (e: Throwable) {
          ffmpegProcesses.remove(processId)
          promise.reject("FFMPEG_FAILED", describe(e), e)
        }
      }
    }

    Function("cancelFfmpeg") { processId: String ->
      cancelledFfmpeg.add(processId)
      ffmpegProcesses[processId]?.destroy()
    }

    // Returns `buckets` peak values (0..1) for drawing a waveform
    AsyncFunction("waveform") { path: String, buckets: Int, promise: Promise ->
      thread {
        try {
          ensureInit()
          val process = ffmpegCommand(
            listOf("-hide_banner", "-nostdin", "-v", "error", "-i", path,
              "-vn", "-ac", "1", "-ar", "2000", "-f", "s16le", "-")
          ).start()
          thread { process.errorStream.readBytes() } // drain stderr
          val bytes = process.inputStream.readBytes()
          process.waitFor()

          val samples = bytes.size / 2
          if (samples == 0) throw Exception("No audio found")
          val buf = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
          val per = max(1, samples / buckets)
          val peaks = DoubleArray(buckets)
          var top = 1.0
          for (b in 0 until buckets) {
            val from = b * per
            if (from >= samples) break
            val to = min(samples, from + per)
            var peak = 0
            for (i in from until to) {
              val v = abs(buf.get(i).toInt())
              if (v > peak) peak = v
            }
            peaks[b] = peak.toDouble()
            if (peak > top) top = peak.toDouble()
          }
          promise.resolve(peaks.map { it / top })
        } catch (e: Throwable) {
          promise.reject("WAVEFORM_FAILED", describe(e), e)
        }
      }
    }
        // Is "All files access" (or old storage permission) granted?
    Function("hasAllFilesAccess") {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        Environment.isExternalStorageManager()
      } else {
        context.checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) ==
          PackageManager.PERMISSION_GRANTED
      }
    }

    // Opens the settings page with the "All files access" switch for this app
    Function("openAllFilesSettings") {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        try {
          context.startActivity(
            Intent(
              Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
              Uri.parse("package:${context.packageName}")
            ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          )
        } catch (e: Throwable) {
          context.startActivity(
            Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          )
        }
        true
      } else {
        false
      }
    }

    // Lists files in the given folders (missing folders are skipped)
    AsyncFunction("listFiles") { dirs: List<String>, promise: Promise ->
      thread {
        try {
          val out = mutableListOf<Map<String, Any>>()
          for (d in dirs) {
            File(d).listFiles()?.forEach { f ->
              if (f.isFile && !f.name.startsWith(".")) {
                out.add(
                  mapOf(
                    "path" to f.absolutePath,
                    "name" to f.name,
                    "modified" to f.lastModified().toDouble()
                  )
                )
              }
            }
          }
          promise.resolve(out)
        } catch (e: Throwable) {
          promise.reject("LIST_FAILED", describe(e), e)
        }
      }
    }

    // Copies a file into the app's cache (for saving and sharing)
    AsyncFunction("copyToCache") { path: String, promise: Promise ->
      thread {
        try {
          val src = File(path)
          val dest = File(context.cacheDir, "status_" + src.name)
          src.copyTo(dest, overwrite = true)
          promise.resolve(dest.absolutePath)
        } catch (e: Throwable) {
          promise.reject("COPY_FAILED", describe(e), e)
        }
      }
    }
        AsyncFunction("pdfInfo") { path: String, promise: Promise ->
      thread {
        try {
          ensurePdfBox()
          loadPdf(path).use { doc -> promise.resolve(mapOf("pages" to doc.numberOfPages)) }
        } catch (e: Throwable) {
          promise.reject("PDF_FAILED", e.message ?: describe(e), e)
        }
      }
    }

    // Smart: shrink images, keep text
    AsyncFunction("compressPdf") { input: String, output: String, quality: Double, maxSide: Int, processId: String, promise: Promise ->
      thread {
        cancelledPdf.remove(processId)
        var doc: PDDocument? = null
        try {
          ensurePdfBox()
          val d = loadPdf(input)
          doc = d
          if (d.isEncrypted) d.isAllSecurityToBeRemoved = true

          val done = IdentityHashMap<COSBase, PDImageXObject?>()
          val seen = Collections.newSetFromMap(IdentityHashMap<COSBase, Boolean>())
          val total = max(1, d.numberOfPages)

          d.pages.forEachIndexed { i, page ->
            checkPdfCancel(processId)
            shrinkResources(d, page.resources, quality.toFloat(), maxSide, done, seen)
            sendEvent("onPdfProgress", mapOf("id" to processId, "progress" to (i + 1).toDouble() / total))
          }

          checkPdfCancel(processId)
          d.save(File(output))
          promise.resolve(null)
        } catch (e: PdfCancelled) {
          File(output).delete()
          promise.reject("CANCELLED", "Cancelled", null)
        } catch (e: Throwable) {
          File(output).delete()
          promise.reject("PDF_FAILED", e.message ?: describe(e), e)
        } finally {
          try { doc?.close() } catch (_: Throwable) {}
        }
      }
    }

    // Scan: every page becomes a JPEG image
    AsyncFunction("rasterizePdf") { input: String, output: String, dpi: Int, quality: Double, processId: String, promise: Promise ->
      thread {
        cancelledPdf.remove(processId)
        var fd: ParcelFileDescriptor? = null
        var renderer: PdfRenderer? = null
        var out: PDDocument? = null
        try {
          ensurePdfBox()
          val f = ParcelFileDescriptor.open(File(input), ParcelFileDescriptor.MODE_READ_ONLY)
          fd = f
          val r = PdfRenderer(f)
          renderer = r
          val o = PDDocument()
          out = o

          for (i in 0 until r.pageCount) {
            checkPdfCancel(processId)
            r.openPage(i).use { page ->
              val pw = page.width.toFloat() // points
              val ph = page.height.toFloat()
              val scale = dpi / 72f
              val bmp = Bitmap.createBitmap(max(1, (pw * scale).toInt()), max(1, (ph * scale).toInt()), Bitmap.Config.ARGB_8888)
              bmp.eraseColor(Color.WHITE)
              bmp.setHasAlpha(false)
              page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_PRINT)

              val img = JPEGFactory.createFromImage(o, bmp, quality.toFloat())
              bmp.recycle()

              val pdPage = PDPage(PDRectangle(pw, ph))
              o.addPage(pdPage)
              PDPageContentStream(o, pdPage).use { cs -> cs.drawImage(img, 0f, 0f, pw, ph) }
            }
            sendEvent("onPdfProgress", mapOf("id" to processId, "progress" to (i + 1).toDouble() / r.pageCount))
          }

          checkPdfCancel(processId)
          o.save(File(output))
          promise.resolve(null)
        } catch (e: PdfCancelled) {
          File(output).delete()
          promise.reject("CANCELLED", "Cancelled", null)
        } catch (e: SecurityException) {
          File(output).delete()
          promise.reject("PDF_FAILED", "This PDF is password protected.", e)
        } catch (e: Throwable) {
          File(output).delete()
          promise.reject("PDF_FAILED", e.message ?: describe(e), e)
        } finally {
          try { out?.close() } catch (_: Throwable) {}
          try { renderer?.close() } catch (_: Throwable) {}
          try { fd?.close() } catch (_: Throwable) {}
        }
      }
    }

    Function("cancelPdf") { processId: String ->
      cancelledPdf.add(processId)
    }

  } //closeing of defination
}