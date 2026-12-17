"use client";
import React, { useState } from "react";
import { Button, Input, Modal } from "antd";
import { AutoComplete, Select, FabricMixer } from "./StudioSelect";
import { cats, colors, occasions, palette } from "../lib/engine";
import { colorHex } from "../lib/garment";
import { updatePiece, fitOptions } from "../lib/editor";
import { shade } from "../lib/shades";
import catalog from "../lib/catalog.json";
const opts = (arr) => arr.map((v) => ({ value: v, label: v }));
const colorOpts = colors.map((value) => ({
  value,
  label: (
    <span className="tint-option">
      <i style={{ background: palette[value].hex }} />
      {value}
    </span>
  ),
}));
const hexRGB = (hex) =>
  hex
    .slice(1)
    .match(/../g)
    .map((x) => parseInt(x, 16));

function FabricColor({ p, set }) {
  const [open, show] = useState(false);
  const [sample, pick] = useState(null);
  const hex = colorHex(p, palette);
  function readPoint(e) {
    const el = e.currentTarget,
      box = el.getBoundingClientRect();
    const x = (e.clientX - box.left) / box.width,
      y = (e.clientY - box.top) / box.height;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(
      el,
      Math.max(0, x * el.naturalWidth - 1),
      Math.max(0, y * el.naturalHeight - 1),
      3,
      3,
      0,
      0,
      1,
      1,
    );
    pick(Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)));
  }
  return (
    <div className="fabric-picker">
      <button
        type="button"
        className="color-readout"
        onClick={() => {
          pick(hexRGB(hex));
          show(true);
        }}
        aria-label={"Adjust fabric color " + hex}
      >
        <i style={{ background: hex }} />
        {hex.toUpperCase()}
      </button>
      <Modal
        open={open}
        title="Match fabric color"
        width={470}
        destroyOnHidden
        okText="Use color"
        onOk={() => {
          set(updatePiece(p, "fabricRGB", sample));
          show(false);
        }}
        onCancel={() => show(false)}
      >
        {p.photo && (
          <>
            <p>Tap the fabric in a well-lit area to sample its color.</p>
            <img
              className="sample-photo"
              alt={p.name}
              draggable={false}
              src={p.photo}
              onClick={readPoint}
            />
          </>
        )}
        {sample && (
          <>
            <div className="sample-color">
              <b>{shade(sample)}</b>
            </div>
            <FabricMixer sample={sample} pick={pick} />
          </>
        )}
        <small>
          Custom colors replace the photographed print in the 3D preview.
        </small>
      </Modal>
    </div>
  );
}

function CutFields({ p, set }) {
  const change = (k, v) => set(updatePiece(p, k, v));
  return (
    <div className="cut-row">
      <label>
        Type
        <AutoComplete
          aria-label="Subtype"
          placeholder="Choose or type"
          options={opts(catalog[p.category] || [])}
          value={p.subCategory || ""}
          onChange={(v) => change("subCategory", v)}
          allowClear
          popupMatchSelectWidth={242}
        />
      </label>
      {fitOptions(p).map(([k, title, value, choices]) => (
        <label key={k}>
          {title}
          <Select
            aria-label={title}
            value={value}
            options={opts(choices)}
            onChange={(v) => change(k, v)}
            popupMatchSelectWidth={182}
          />
        </label>
      ))}
      <div className="color-label">
        Fabric
        <FabricColor p={p} set={set} />
      </div>
    </div>
  );
}

export function QueueFields({ p, set }) {
  const [expanded, toggle] = useState(false);
  return (
    <div className="review-fields">
      <div className="quick">
        <Input
          aria-label="Garment name"
          value={p.name}
          onChange={(e) => set(updatePiece(p, "name", e.target.value))}
        />
        <Select
          aria-label="Garment category"
          options={opts(cats)}
          value={p.category}
          onChange={(v) => set(updatePiece(p, "category", v))}
        />
        <Select
          aria-label="Garment color"
          options={colorOpts}
          value={p.colorName}
          onChange={(v) => set(updatePiece(p, "colorName", v))}
        />
        <Button onClick={() => toggle(!expanded)} aria-expanded={expanded}>
          {expanded ? "Close" : "Edit tags"}
        </Button>
      </div>
      <CutFields p={p} set={set} />
      {expanded && <Editor p={p} set={set} extras />}
    </div>
  );
}

export function Editor({ p, set, extras = false }) {
  const change = (k) => (v) => set(updatePiece(p, k, v));
  const fields = {
    secondaryColor: "Second color",
    pattern: "Pattern",
    formality: "Formality",
    warmth: "Warmth",
    occasions: "Occasions",
    styleNotes: "Styling notes",
  };
  return (
    <div className="review-fields">
      {!extras && (
        <>
          <div className="editor essentials">
            <label>
              Name
              <Input
                aria-label="Name"
                value={p.name}
                onChange={(e) => change("name")(e.target.value)}
              />
            </label>
            <label>
              Category
              <Select
                aria-label="Category"
                options={opts(cats)}
                value={p.category}
                onChange={change("category")}
              />
            </label>
            <label>
              Color
              <Select
                aria-label="Color"
                options={colorOpts}
                value={p.colorName}
                onChange={change("colorName")}
              />
            </label>
          </div>
          <CutFields p={p} set={set} />
        </>
      )}
      <div className="editor more-tags">
        {Object.entries(fields).map(([k, title]) => {
          const choices = {
            pattern: ["Solid", "Striped", "Checked", "Floral", "Graphic"],
            secondaryColor: colors,
            formality: [1, 2, 3, 4],
            warmth: [1, 2, 3],
            occasions,
          }[k];
          return (
            <label key={k}>
              {title}
              {choices ? (
                <Select
                  aria-label={title}
                  mode={k === "occasions" ? "multiple" : undefined}
                  value={p[k] || undefined}
                  options={
                    k === "secondaryColor"
                      ? colorOpts
                      : k === "formality" || k === "warmth"
                        ? choices.map((value, i) => ({
                            value,
                            label:
                              value +
                              " · " +
                              (k === "formality"
                                ? ["Sporty", "Casual", "Smart", "Formal"]
                                : ["Light", "Mid", "Warm"])[i],
                          }))
                        : opts(choices)
                  }
                  allowClear={k === "secondaryColor"}
                  placeholder={k === "secondaryColor" ? "None" : "Choose"}
                  onChange={(v) => change(k)(v ?? "")}
                  popupMatchSelectWidth={k === "occasions" ? undefined : 192}
                />
              ) : (
                <Input.TextArea
                  aria-label={title}
                  value={p[k]}
                  autoSize={{ minRows: 2, maxRows: 5 }}
                  onChange={(e) => change(k)(e.target.value)}
                />
              )}
            </label>
          );
        })}
      </div>
    </div>
  );
}
