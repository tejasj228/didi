let worker;

export function identify(photo) {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Local vision runs in the browser only"));
  }
  worker ??= new Worker(
    new URL("../workers/vision.worker.js", import.meta.url),
    { type: "module" },
  );
  return new Promise((resolve, reject) => {
    const failed = (e) => {
      clearTimeout(timer);
      worker?.terminate();
      worker = null;
      reject(e);
    };
    const timer = setTimeout(() => failed(Error("Classifier timeout")), 45000);
    worker.onerror = failed;
    worker.onmessage = ({ data }) => {
      clearTimeout(timer);
      if (data.error) failed(Error(data.error));
      else resolve(data);
    };
    worker.postMessage(photo);
  });
}
