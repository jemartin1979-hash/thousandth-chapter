// A transport may ignore abort. Only return a result that arrived in time.
async function deadline(start, ms = 20000, parent) {
  const controller = new AbortController();
  let timer, cancel;
  const limit = new Promise((_, reject) => {
    cancel = () => {
      reject(Error("Comparison cancelled."));
      controller.abort();
    };
    parent?.addEventListener("abort", cancel);
    timer = setTimeout(() => {
      const error = Error(
        "Account or library check timed out. Reconnect and retry.",
      );
      error.name = "TimeoutError";
      reject(error);
      controller.abort();
    }, ms);
  });
  try {
    if (parent?.aborted) throw Error("Comparison cancelled.");
    return await Promise.race([start(controller.signal), limit]);
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener("abort", cancel);
  }
}
module.exports = { deadline };
