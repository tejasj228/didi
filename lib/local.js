let worker;
let warmed = false;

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
      warmed = false;
      reject(e);
    };
    const timer = setTimeout(
      () => failed(Error("Classifier timeout")),
      warmed ? 20000 : 90000,
    );
    worker.onerror = failed;
    worker.onmessage = ({ data }) => {
      clearTimeout(timer);
      if (data.error) failed(Error(data.error));
      else {
        warmed = true;
        resolve(data);
      }
    };
    worker.postMessage(photo);
  });
}
