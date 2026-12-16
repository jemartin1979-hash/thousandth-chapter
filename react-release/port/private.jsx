import { prepareYear } from "../native/model";
import { File, Paths } from "expo-file-system";
import { openReview } from "./review";
// Recover the last committed snapshot if Android interrupted a replacement.
function paths(key) {
  return [".json", ".previous", ".tmp"].map(
    (s) => new File(Paths.document, key + s),
  );
}
export const files = {
  read(key) {
    const [file, previous] = paths(key);
    if (!file.exists && previous.exists) {
      previous.move(file);
      return paths(key)[0].text();
    }
    return file.exists ? file.text() : null;
  },
  previous(key) {
    const [, backup] = paths(key);
    return backup.exists ? backup.text() : null;
  },
  recover(key, expected, saved) {
    const [file, backup] = paths(key);
    if (
      !file.exists ||
      !backup.exists ||
      file.textSync() !== expected ||
      backup.textSync() !== saved
    )
      throw Error("Local files changed. Retry before restoring.");
    const damaged = new File(Paths.document, key + ".unreadable-" + Date.now());
    if (damaged.exists) throw Error("Retry recovery.");
    file.move(damaged);
    try {
      backup.move(paths(key)[0]);
    } catch (error) {
      const [current] = paths(key);
      if (!current.exists) damaged.move(current);
      throw error;
    }
  },
  write(key, value) {
    const [file, previous, temp] = paths(key);
    if (temp.exists) temp.delete();
    temp.create();
    temp.write(value);
    if (temp.textSync() !== value)
      throw Error("Private storage verification failed");
    if (file.exists) {
      if (previous.exists) previous.delete();
      file.move(previous);
    }
    try {
      temp.move(paths(key)[0]);
    } catch (error) {
      const [current, backup] = paths(key);
      if (!current.exists && backup.exists) backup.move(current);
      throw error;
    }
  },
};
export function openPrivateLibrary(auth, hasPremium, defaults, report, signal) {
  return openReview(auth, hasPremium, files, defaults, report, prepareYear, signal);
}
