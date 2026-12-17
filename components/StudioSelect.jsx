"use client";
import React, { useState } from "react";
import { AutoComplete as AntComplete, Select as AntSelect, Input } from "antd";
import { palette } from "../lib/engine";
import { colorHex } from "../lib/garment";

const shapes = {
  Top: "M8 4C8 8 16 8 16 4L21 7L19 12L16.5 10.5V20H7.5V10.5L5 12L3 7Z",
  Bottom: "M7 3H17L19 21H14L12 10L10 21H5ZM7 6H17",
  Outerwear:
    "M9 3L4 6L2 18L5.5 19L7 12V21H17V12L18.5 19L22 18L20 6L15 3M9 3L12 8L15 3M12 8V21M7 15L9 14M17 15L15 14",
  Shoes:
    "M3 8C6 11 9 10 10 7L15 12C18 14 21 13 21 17V19H3ZM3 16H21M10 12L12 10M12 14L14 12",
  Accessory: "M5 8H19L21 20H3ZM8 10V7A4 4 0 0 1 16 7V10",
  Newest: "M12 6V12L16 14M21 12A9 9 0 1 1 3 12A9 9 0 1 1 21 12",
  "Most Worn": "M5 7L9 3L13 7M9 3V19M14 11H20M14 15H18M14 19H16",
  "Least Worn": "M5 15L9 19L13 15M9 19V3M14 11H20M14 7H18M14 3H16",
  Color:
    "M12 3A9 9 0 1 0 12 21C16 21 12 15 16 15C22 15 22 8 18 5Q15 3 12 3ZM6 12H6.1M9 8H9.1M14 7H14.1M17 10H17.1",
  Checked: "M4 4H20V20H4ZM4 9H20M4 15H20M9 4V20M15 4V20",
  Striped: "M4 4H20V20H4ZM4 11L11 4M4 17L17 4M7 20L20 7M13 20L20 13",
  Solid: "M5 5H19V19H5Z",
  Floral:
    "M9 9C5 3 19 3 15 9C21 5 21 19 15 15C19 21 5 21 9 15C3 19 3 5 9 9ZM11 12H13",
  Graphic: "M4 20L8 13L12 17L16 9L21 20ZM8 6A2 2 0 1 1 8 10A2 2 0 1 1 8 6",
  check: "M4.5 12.5L9.8 17.7L19.8 6.7",
  close: "M6 6L18 18M18 6L6 18",
  down: "M5 9L12 16L19 9",
};
function Icon({ name, size = 18 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={name === "Solid" ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={["check", "down"].includes(name) ? 2.6 : 1.65}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={shapes[name]} />
    </svg>
  );
}
const chevron = (
  <span className="studio-arrow">
    <Icon name="down" size={15} />
  </span>
);
function Option({ option, level, chosen }) {
  const { value, label, item } = option;
  const icon = typeof value === "string" && Object.hasOwn(shapes, value);
  return (
    <div className="studio-choice">
      {item?.photo ? (
        <img src={item.photo} alt="" />
      ) : icon ? (
        <span className="choice-icon">
          <Icon name={value} />
        </span>
      ) : null}
      <span className="choice-caption">
        {item ? item.name : label}
        {item && (
          <small>
            <i style={{ backgroundColor: colorHex(item, palette) }} />
            {item.colorName} · {item.category}
          </small>
        )}
      </span>
      {level > 0 && (
        <span className="level-meter" aria-hidden="true">
          {Array.from({ length: level }, (_, i) => (
            <i key={i} className={i < value ? "lit" : ""} />
          ))}
        </span>
      )}
      <span className={"choice-check" + (chosen ? " on" : "")}>
        {chosen && <Icon name="check" size={14} />}
      </span>
    </div>
  );
}
const empty = <span className="choice-empty">No matching pieces</span>;
function menu(props) {
  const values = Array.isArray(props.value) ? props.value : [props.value];
  const level =
    props["aria-label"] === "Warmth"
      ? 3
      : props["aria-label"] === "Formality"
        ? 4
        : 0;
  return {
    classNames: { popup: { root: "studio-menu" } },
    className: "studio-select",
    optionRender: ({ data }) => (
      <Option
        option={data}
        chosen={values.includes(data.value)}
        level={level}
      />
    ),
    virtual: false,
    listHeight: 244,
    notFoundContent: empty,
  };
}

// Keep the combobox, keyboard navigation and placement provided by Ant Design.
// Only the studio's visual affordances and option content are custom.
export function Select(props) {
  const multi = props.mode === "multiple";
  return (
    <AntSelect
      {...menu(props)}
      {...props}
      suffixIcon={chevron}
      menuItemSelectedIcon={null}
      removeIcon={<Icon name="close" size={13} />}
      allowClear={
        props.allowClear
          ? { clearIcon: <Icon name="close" size={15} /> }
          : false
      }
      popupMatchSelectWidth={
        props.popupMatchSelectWidth ?? (multi ? true : 196)
      }
    />
  );
}

export function AutoComplete(props) {
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState(null);
  const commit = (value) => {
    const next = value?.trim();
    if (next && next !== props.value) props.onChange(next);
    setDraft(null);
    setQuery("");
  };
  const [open, toggle] = useState(false);
  const filtered = (props.options || []).filter((x) =>
    x.value.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <AntComplete
      {...menu(props)}
      {...props}
      value={draft ?? props.value}
      options={filtered}
      onChange={(v) => setDraft(v ?? "")}
      onBlur={() => commit(draft)}
      onSelect={commit}
      onInputKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          setDraft(null);
          setQuery("");
        }
        if (e.key === "Enter" && !filtered.length) {
          commit(draft);
          toggle(false);
        }
      }}
      onSearch={setQuery}
      onOpenChange={(x) => {
        toggle(x);
        if (!x) setQuery("");
      }}
      open={open}
      notFoundContent={
        <span className="choice-empty">Your custom type will be kept.</span>
      }
      allowClear={false}
    >
      <Input
        suffix={chevron}
        aria-label={props["aria-label"]}
        onFocus={(e) => e.target.select()}
        onClick={() => toggle(true)}
      />
    </AntComplete>
  );
}

export function FabricMixer({ sample, pick }) {
  const hex = colorHex({ fabricRGB: sample }, palette).toUpperCase();
  const [draft, setDraft] = useState(null);
  return (
    <div className="fabric-mixer">
      <div className="fabric-channels">
        {["Red", "Green", "Blue"].map((name, i) => (
          <label key={name}>
            <span>{name}</span>
            <input
              type="range"
              aria-label={name}
              value={sample[i]}
              min="0"
              max="255"
              onChange={(e) => {
                setDraft(null);
                pick(
                  sample.map((c, j) => (j === i ? Number(e.target.value) : c)),
                );
              }}
            />
            <output>{sample[i]}</output>
          </label>
        ))}
      </div>
      <label className="fabric-hex">
        <span style={{ backgroundColor: hex }} />
        <input
          aria-label="Fabric hex"
          autoComplete="off"
          value={draft ?? hex}
          spellCheck={false}
          maxLength={7}
          onFocus={(e) => e.target.select()}
          onBlur={() => setDraft(null)}
          onChange={(e) => {
            const txt = e.target.value.toUpperCase();
            setDraft(txt);
            if (/^#?[A-F0-9]{6}$/.test(txt))
              pick(
                txt
                  .replace("#", "")
                  .match(/../g)
                  .map((x) => parseInt(x, 16)),
              );
          }}
        />
      </label>
    </div>
  );
}
