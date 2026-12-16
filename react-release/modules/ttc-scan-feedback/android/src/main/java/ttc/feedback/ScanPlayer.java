package ttc.feedback;
import android.content.Context;
import android.media.AudioManager;
import android.media.MediaPlayer;

final class ScanPlayer {
  private MediaPlayer player;
  synchronized void play(Context context, int resource) {
    close();
    AudioManager manager = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
    if (manager == null || manager.getRingerMode() != AudioManager.RINGER_MODE_NORMAL) return;
    try {
      player = MediaPlayer.create(context.getApplicationContext(), resource);
      if (player == null) return;
      player.setOnCompletionListener(this::release);
      player.setOnErrorListener((p, what, extra) -> { release(p); return true; });
      player.start();
    } catch (RuntimeException ignored) { close(); }
  }
  private synchronized void release(MediaPlayer p) {
    if (player == p) close();
  }
  synchronized void close() {
    if (player != null) {
      player.release();
      player = null;
    }
  }
}
