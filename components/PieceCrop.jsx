"use client";
import React, { useEffect, useRef, useState } from "react";
import { App, Modal } from "antd";
import { Select } from "./StudioSelect";
import { compress } from "../lib/engine";
import { identify } from "../lib/local";

const start = { left: 0.12, top: 0.1, width: 0.76, height: 0.8 };
const clamp = (n, max = 1) => Math.min(max, Math.max(0, n));
function point(e) {
  const box = e.currentTarget.getBoundingClientRect();
  return [
    clamp((e.clientX - box.left) / box.width),
    clamp((e.clientY - box.top) / box.height),
  ];
}

export default function PieceCrop({ files, add, close }) {
  const [index, setIndex] = useState(0);
  const [url, setUrl] = useState("");
  const [selection, select] = useState(start);
  const [busy, setBusy] = useState(false);
  const source = useRef(null);
  const origin = useRef(null);
  const { message } = App.useApp();
  useEffect(() => {
    const src = URL.createObjectURL(files[index]);
    setUrl(src);
    select(start);
    return () => URL.revokeObjectURL(src);
  }, [index, files]);
  function drag(e) {
    if (!origin.current || busy) return;
    const [x, y] = point(e),
      [u, v] = origin.current;
    select({
      left: Math.min(x, u),
      top: Math.min(y, v),
      width: Math.abs(x - u),
      height: Math.abs(y - v),
    });
  }
  function adjust(e) {
    const dx =
      e.key === "ArrowLeft" ? -0.02 : e.key === "ArrowRight" ? 0.02 : 0;
    const dy = e.key === "ArrowUp" ? -0.02 : e.key === "ArrowDown" ? 0.02 : 0;
    if (!dx && !dy) return;
    e.preventDefault();
    const { left, top, width, height } = selection;
    if (e.shiftKey)
      select({
        left,
        top,
        width: Math.max(0.04, clamp(width + dx, 1 - left)),
        height: Math.max(0.04, clamp(height + dy, 1 - top)),
      });
    else
      select({
        left: clamp(left + dx, 1 - width),
        top: clamp(top + dy, 1 - height),
        width,
        height,
      });
  }
  async function scan() {
    if (busy) return;
    const img = source.current;
    if (!img?.naturalWidth) return message.error("Choose a readable photo.");
    const { left, top, width, height } = selection;
    const w = img.naturalWidth * width,
      h = img.naturalHeight * height;
    if (Math.min(w, h) < 10) return message.info("Select a larger area.");
    setBusy(true);
    try {
      const q = Math.min(1, 1440 / Math.max(w, h));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(w * q);
      canvas.height = Math.round(h * q);
      canvas
        .getContext("2d")
        .drawImage(
          img,
          img.naturalWidth * left,
          img.naturalHeight * top,
          w,
          h,
          0,
          0,
          canvas.width,
          canvas.height,
        );
      const blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/png"),
      );
      if (!blob) throw Error("No image data");
      const file = new File([blob], "New piece.png", { type: "image/png" });
      const { source: photo, ...row } = await compress(file);
      let match;
      try {
        const res = await identify({
          photo: photo || row.photo,
          thumbnail: row.photo,
          original: photo ? null : file,
          singleOnly: true,
        });
        match = res.items[0];
      } catch {
        message.info("Added the crop for manual tagging.");
      }
      add({
        ...row,
        ...match,
        photo: row.photo,
        sourceIndex: index + 1,
        uncertain: !match || match.uncertain,
      });
    } catch {
      message.error("Could not read that area. Try another photo.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title="Add a missed piece"
      width={580}
      open
      okText="Scan selection"
      onOk={scan}
      onCancel={() => !busy && close()}
      confirmLoading={busy}
      cancelButtonProps={{ disabled: busy }}
      closable={!busy}
    >
      {files.length > 1 && (
        <Select
          popupMatchSelectWidth={true}
          style={{ width: "100%" }}
          aria-label="Choose source photo"
          value={index}
          onChange={setIndex}
          disabled={busy}
          options={files.map((f, i) => ({
            value: i,
            label: "Photo " + (i + 1) + " · " + f.name,
          }))}
        />
      )}
      <p>
        Drag a box around one item in the original photo. Leave a little room
        around the edges.
      </p>
      <div className="crop-wrap">
        <div
          className="crop-image"
          tabIndex={0}
          role="group"
          aria-label="Selected area. Use arrows to move and Shift with arrows to resize."
          onKeyDown={adjust}
          onPointerDown={(e) => {
            if (!busy) {
              e.currentTarget.setPointerCapture(e.pointerId);
              origin.current = point(e);
            }
          }}
          onPointerMove={drag}
          onPointerUp={() => (origin.current = null)}
          onPointerCancel={() => (origin.current = null)}
        >
          <img
            alt="Original upload"
            ref={source}
            draggable={false}
            src={url || undefined}
          />
          <div
            style={Object.fromEntries(
              Object.entries(selection).map(([key, n]) => [key, n * 100 + "%"]),
            )}
          />
        </div>
      </div>
      <small>Use arrow keys to move the box. Hold Shift to resize it.</small>
    </Modal>
  );
}
