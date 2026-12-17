"use client";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  App,
  Button,
  Input,
  Modal,
  Popconfirm,
  Progress,
  Segmented,
  Spin,
  Splitter,
} from "antd";
import {
  CheckOutlined,
  CloudUploadOutlined,
  DeleteOutlined,
  HeartOutlined,
  LockOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import { openDB } from "idb";
import dayjs from "dayjs";
import {
  Picture,
  StampSuccessIllustration,
  StatePanel,
  WardrobeMark,
  WardrobeProcessGuide,
} from "./Art";
import {
  cats,
  compress,
  matches,
  occasions,
  outfits,
  palette,
  weather,
} from "../lib/engine";
import { identify } from "../lib/local";
import dynamic from "next/dynamic";
import { Select } from "./StudioSelect";
import PieceCrop from "./PieceCrop";
import { QueueFields, Editor } from "./GarmentFields";
import { previewOutfit, fillDetails, applyRescan } from "../lib/editor";
import { colorHex } from "../lib/garment";

const Fitting3D = dynamic(() => import("./Fitting3D"), {
  ssr: false,
  loading: () => (
    <div className="fitting-loading">
      <Spin />
      Preparing preview
    </div>
  ),
});

let dbPromise;
function getDB() {
  dbPromise ??= openDB("atelier", 1, {
    upgrade: (d) => d.createObjectStore("closet"),
  });
  return dbPromise;
}

const opts = (arr) => arr.map((value) => ({ value, label: value }));
const today = () => dayjs().format("YYYY-MM-DD");
const VALID_TABS = ["OOTD", "Wardrobe", "Lookbook"];

function useEntrancePhase(ms) {
  const [on, set] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => set(false), ms);
    return () => clearTimeout(t);
  }, [ms]);
  return on;
}

function useCountUp(n) {
  const [x, set] = useState(n);
  useEffect(() => {
    let id;
    const t = performance.now();
    function tick(now) {
      const r = Math.min(1, (now - t) / 440);
      set(Math.round(n * (1 - (1 - r) ** 3)));
      if (r < 1) id = requestAnimationFrame(tick);
    }
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      set(n);
    } else {
      id = requestAnimationFrame(tick);
    }
    return () => cancelAnimationFrame(id);
  }, [n]);
  return x;
}

function KPI({ n, text }) {
  return (
    <div className="kpi">
      <b aria-label={String(n)}>{useCountUp(n).toLocaleString()}</b>
      {text}
    </div>
  );
}

function Pills({ arr, v, set, className = "" }) {
  return (
    <div className={className ? "row pills " + className : "row pills"}>
      {arr.map((x) => (
        <Button
          key={x}
          aria-pressed={v === x}
          type={v === x ? "primary" : "default"}
          onClick={() => set(x)}
        >
          {x}
        </Button>
      ))}
    </div>
  );
}

function Pairs({ p, items, o, open, n = 4 }) {
  const list = matches(p, items, o).slice(0, n);
  return list.length ? (
    list.map(({ b, reason, score }) => (
      <button className="pair" key={b.id} onClick={() => open(b)}>
        <Picture p={b} />
        <span>
          {b.name}
          <small>{reason}</small>
        </span>
        <b className={score >= 90 ? "green" : "gold"}>{score}%</b>
      </button>
    ))
  ) : (
    <StatePanel type="none">
      Add another category with similar formality.
    </StatePanel>
  );
}

function Wardrobe({ items, open }) {
  const [cat, set] = useState("All");
  const [q, query] = useState("");
  const [sort, order] = useState("Newest");
  const enter = useEntrancePhase(900);

  const list = items
    .filter(
      (p) =>
        (cat === "All" || cat === p.category) &&
        [
          p.name,
          p.category,
          p.subCategory,
          p.colorName,
          p.pattern,
          ...(p.occasions || []),
        ]
          .join(" ")
          .toLowerCase()
          .includes(q.toLowerCase()),
    )
    .sort((a, b) =>
      sort === "Newest"
        ? 0
        : sort === "Color"
          ? a.colorName.localeCompare(b.colorName)
          : (a.wear.length - b.wear.length) * (sort === "Most Worn" ? -1 : 1),
    );

  return (
    <section className="panel scroll">
      <div className="row spread">
        <Pills arr={["All", ...cats]} v={cat} set={set} />
        <div className="row">
          <Input
            allowClear
            prefix={<SearchOutlined />}
            placeholder="Search clothes"
            aria-label="Search clothes"
            value={q}
            onChange={(e) => query(e.target.value)}
          />
          <Select
            aria-label="Sort wardrobe"
            value={sort}
            options={opts(["Newest", "Most Worn", "Least Worn", "Color"])}
            onChange={order}
          />
        </div>
      </div>
      <div className="grid">
        {list.map((p, i) => (
          <button
            className={enter ? "item row-enter" : "item"}
            style={{ "--delay": Math.min(i, 12) * 30 + "ms" }}
            key={p.id}
            onClick={() => open(p)}
          >
            <Picture p={p} />
            <strong>{p.name}</strong>
            <small>
              {p.colorName} · {p.category}
            </small>
            <b>{p.wear.length} wears</b>
          </button>
        ))}
      </div>
      {!list.length && (
        <StatePanel type="none">
          No matches. Try another category or search.
        </StatePanel>
      )}
    </section>
  );
}

export default function Studio() {
  const { message } = App.useApp();
  const picker = useRef(null);
  const locked = useRef(false);

  const [tab, setTab] = useState("OOTD");
  const [data, display] = useState(null);
  const [sources, setSources] = useState([]);
  const [cropping, setCropping] = useState(false);
  const [queue, review] = useState(null);
  const [progress, report] = useState(null);
  const [warning, warn] = useState("");
  const [edit, open] = useState(null);
  const [rescanning, scanBusy] = useState(false);
  const [preview, showFit] = useState(null);
  const [o, occasion] = useState("Casual");
  const [w, climate] = useState("Mild");
  const [anchor, pin] = useState("");
  const [idx, change] = useState(0);
  const [focus, explore] = useState("");
  const [narrow, resize] = useState(false);
  const [failure, fail] = useState(false);

  const nav = (nextTab) => {
    const clean = VALID_TABS.includes(nextTab) ? nextTab : "OOTD";
    setTab(clean);
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", "#" + clean);
    }
  };

  useEffect(() => {
    const hashTab = window.location.hash.replace(/^#\/?/, "");
    if (VALID_TABS.includes(hashTab)) setTab(hashTab);
    if (occasions.includes(localStorage.occasion)) {
      occasion(localStorage.occasion);
    }
    if (weather.includes(localStorage.weather)) {
      climate(localStorage.weather);
    }
    resize(window.innerWidth <= 1080);
    getDB()
      .then((d) => d.get("closet", "main"))
      .then((x) =>
        display(
          x
            ? { ...x, items: (x.items || []).map(fillDetails) }
            : { items: [], looks: [] },
        ),
      )
      .catch(() => fail(true));

    const onResize = () => resize(window.innerWidth <= 1080);
    const onHash = () => {
      const next = window.location.hash.replace(/^#\/?/, "");
      if (VALID_TABS.includes(next)) setTab(next);
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("hashchange", onHash);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("hashchange", onHash);
    };
  }, []);

  const { items = [], looks = [] } = data || {};
  const find = (id) => items.find((p) => p.id === id);

  const { best, count } = useMemo(
    () => outfits(items, o, w, anchor),
    [items, o, w, anchor],
  );

  const look = best.length ? best[idx % best.length] : null;
  const ps = look ? look.pieceIds.map(find).filter(Boolean) : [];
  const base = find(focus) || find(anchor) || items[0];

  function reset() {
    change(0);
  }

  async function save(next, success) {
    if (locked.current) return false;
    locked.current = true;
    try {
      await (await getDB()).put("closet", next, "main");
      display(next);
      if (success) {
        message.success({
          icon: <StampSuccessIllustration />,
          content: success,
        });
      }
      return true;
    } catch {
      message.error("Could not save. Check browser storage and retry.");
      return false;
    } finally {
      locked.current = false;
    }
  }

  async function upload(files) {
    if (queue || progress || edit || rescanning) return;
    const valid = [...files].filter((f) => f.type.startsWith("image/"));
    if (!valid.length) return message.error("Choose images to upload.");
    setSources(valid);
    review([]);
    warn("");
    const scanned = [];
    let failures = 0,
      unreadable = 0;
    for (const [i, file] of valid.entries()) {
      report({
        text: "Scanning photo " + (i + 1) + " of " + valid.length,
        pct: Math.round((100 * i) / valid.length),
      });
      let input;
      try {
        input = await compress(file);
      } catch {
        unreadable++;
        continue;
      }
      const { source, ...row } = input;
      try {
        const res = await identify({
          photo: source || row.photo,
          thumbnail: row.photo,
          original: source ? null : file,
        });
        res.items.forEach((item) =>
          scanned.push({
            ...row,
            ...item,
            id: crypto.randomUUID(),
            sourceIndex: i + 1,
          }),
        );
      } catch (e) {
        console.error(e);
        failures++;
        scanned.push({ ...row, uncertain: true, sourceIndex: i + 1 });
      }
    }
    warn(
      [
        unreadable && unreadable + " photos could not be read.",
        failures &&
          failures +
            " photos need manual tags. The local scanner could not complete them.",
      ]
        .filter(Boolean)
        .join(" "),
    );
    review(scanned.map(fillDetails));
    report(null);
  }

  const keyOf = (l) => [...l.pieceIds].sort().join("|");
  const saved = look && looks.some((l) => keyOf(l) === keyOf(look));

  function wear(l) {
    const day = today();
    save(
      {
        items: items.map((p) =>
          l.pieceIds.includes(p.id) && !p.wear.includes(day)
            ? { ...p, wear: [...p.wear, day] }
            : p,
        ),
        looks: looks.map((x) =>
          keyOf(x) === keyOf(l) ? { ...x, date: day } : x,
        ),
      },
      "Worn today",
    );
  }

  if (failure) {
    return (
      <StatePanel type="error">
        Enable browser storage, then reload to open your closet.
      </StatePanel>
    );
  }

  if (!data) {
    return (
      <div className="loading">
        <Spin size="large" />
      </div>
    );
  }

  const full = items.length > 0;
  const brand = (
    <div className="brand">
      <WardrobeMark />
      Atelier Capsule
    </div>
  );

  const select = (value, set) => (
    <Select
      aria-label={set === pin ? "Anchor piece" : "Pair with"}
      popupMatchSelectWidth={true}
      showSearch
      optionFilterProp="search"
      value={value}
      options={[
        ...(!value || set === pin
          ? [{ value: "", label: "Any piece", search: "Any piece" }]
          : []),
        ...items.map((p) => ({
          value: p.id,
          item: p,
          label: p.name,
          search: [p.name, p.colorName, p.category, p.subCategory].join(" "),
        })),
      ]}
      onChange={(v) => {
        set(v);
        if (set === pin) {
          reset();
          explore(v);
        }
      }}
    />
  );

  return (
    <main
      className={full ? "workspace" : "landing"}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        upload(e.dataTransfer.files);
      }}
    >
      <input
        hidden
        ref={picker}
        type="file"
        multiple
        accept="image/*"
        onChange={(e) => {
          upload(e.target.files);
          e.target.value = "";
        }}
      />

      {!full ? (
        <>
          <header>{brand}</header>
          <div className="hero">
            <section>
              <h1>
                Style your closet
                <br />
                in <em>seconds</em>.
              </h1>
              <p>
                Drop in photos of your clothes. Detect colors and garment types
                locally, then inspect outfits on a 3D mannequin.
              </p>
              <div className="row actions">
                <Button
                  type="primary"
                  icon={<CloudUploadOutlined />}
                  onClick={() => picker.current?.click()}
                >
                  Import Photos
                </Button>
              </div>
              <small>
                <LockOutlined /> Runs on-device. Photos are stored locally in
                this browser&apos;s IndexedDB.
              </small>
            </section>
            <WardrobeProcessGuide />
          </div>
        </>
      ) : (
        <>
          <header className="ctx-bar panel">
            {brand}
            <Segmented
              options={VALID_TABS}
              value={tab}
              onChange={(v) => nav(v)}
            />
            <div className="row">
              <KPI n={items.length} text="Total Items" />
              <KPI n={count} text="Possible Outfits" />
              <KPI n={looks.length} text="Saved Looks" />
            </div>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => picker.current?.click()}
            >
              Add Clothes
            </Button>
          </header>

          {tab === "Wardrobe" ? (
            <div key="Wardrobe" className="tab-stage scroll">
              <Wardrobe items={items} open={open} />
            </div>
          ) : tab === "Lookbook" ? (
            <section key="Lookbook" className="scroll tab-stage">
              <h2>Lookbook</h2>
              {!looks.length && (
                <StatePanel type="empty">
                  Save an outfit from OOTD to see it here.
                  <Button onClick={() => nav("OOTD")}>Build an outfit</Button>
                </StatePanel>
              )}
              <div className="grid books">
                {looks.map((l) => (
                  <article className="panel" key={l.id}>
                    <div className="mini">
                      {l.pieceIds.map((id) => (
                        <Picture key={id} p={find(id)} />
                      ))}
                    </div>
                    <h3>{l.title}</h3>
                    <Button className="view3" onClick={() => showFit(l)}>
                      View in 3D
                    </Button>
                    <div className="row">
                      <b className="gold">{l.o}</b>
                      <b>{l.w}</b>
                    </div>
                    <p>
                      {l.date
                        ? "Last worn " + dayjs(l.date).format("DD MMM YYYY")
                        : "Unworn"}
                    </p>
                    <div className="row">
                      <Button
                        type="primary"
                        disabled={l.date === today()}
                        onClick={() => wear(l)}
                      >
                        Wear today
                      </Button>
                      <Popconfirm
                        title="Delete this saved look?"
                        onConfirm={() =>
                          save({ items, looks: looks.filter((x) => x !== l) })
                        }
                      >
                        <Button danger icon={<DeleteOutlined />}>
                          Delete
                        </Button>
                      </Popconfirm>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ) : (
            <Splitter
              key="OOTD"
              className="tab-stage"
              layout={narrow ? "vertical" : "horizontal"}
            >
              <Splitter.Panel
                defaultSize={narrow ? undefined : "40%"}
                min={narrow ? undefined : "32%"}
                max={narrow ? undefined : "58%"}
                resizable={!narrow}
              >
                <section className="panel controls">
                  <h2>Plan your outfit</h2>
                  <label>Occasion</label>
                  <Pills
                    arr={occasions}
                    v={o}
                    set={(v) => {
                      occasion(v);
                      localStorage.occasion = v;
                      reset();
                    }}
                  />
                  <label>Weather</label>
                  <Pills
                    className="orchid-pills"
                    arr={weather}
                    v={w}
                    set={(v) => {
                      climate(v);
                      localStorage.weather = v;
                      reset();
                    }}
                  />
                  <label>Anchor piece</label>
                  {select(anchor, pin)}
                  <div className="row actions">
                    <Button
                      type="primary"
                      icon={<ReloadOutlined />}
                      disabled={!best.length}
                      onClick={() => {
                        change(idx + 1);
                        if (narrow) {
                          document
                            .querySelector(".slip__paper")
                            ?.scrollIntoView();
                        }
                      }}
                    >
                      Suggest Outfit
                    </Button>
                  </div>
                  <hr />
                  <h3>What goes well with what?</h3>
                  {base && select(base.id, explore)}
                  {base && <Pairs {...{ items, o, open }} p={base} n={3} />}
                </section>
              </Splitter.Panel>
              <Splitter.Panel>
                <section className="panel slip__paper">
                  <div className="row spread">
                    <strong>OUTFIT OF THE DAY</strong>
                    <b>{dayjs().format("DD MMM YYYY")}</b>
                  </div>
                  {!look ? (
                    <StatePanel type="none">
                      Choose a top and bottom or a dress. Try mild weather,
                      clear your anchor or edit formality in Wardrobe.
                    </StatePanel>
                  ) : (
                    <div>
                      <div className="row spread">
                        <h2>{look.title}</h2>
                        <b className="gold">{look.score}% match</b>
                      </div>
                      <div className="tryOn">
                        <Fitting3D pieces={ps} onExpand={() => showFit(look)} />
                        <div className="pieces" key={look.pieceIds.join()}>
                          {ps.map((p, i) => (
                            <button
                              className="print-line"
                              style={{ "--delay": i * 90 + "ms" }}
                              key={p.id}
                              onClick={() => open(p)}
                            >
                              <Picture p={p} />
                              {p.name}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="row swatches">
                        {ps.map((p) => (
                          <span
                            key={p.id}
                            style={{
                              background: colorHex(p, palette),
                            }}
                            title={p.colorName}
                          />
                        ))}
                      </div>
                      <aside>
                        <strong>Stylist notes</strong>
                        <p>
                          {look.rationale} {look.stylingTip}
                        </p>
                      </aside>
                      <div className="actions row">
                        <Button
                          className="orchid-btn"
                          icon={<HeartOutlined />}
                          type="primary"
                          disabled={saved}
                          onClick={() =>
                            save(
                              {
                                items,
                                looks: [
                                  {
                                    ...look,
                                    id: crypto.randomUUID(),
                                    o,
                                    w,
                                    date: ps.every((p) =>
                                      p.wear.includes(today()),
                                    )
                                      ? today()
                                      : null,
                                  },
                                  ...looks,
                                ],
                              },
                              "Saved to Lookbook",
                            )
                          }
                        >
                          {saved ? "Saved" : "Save Look"}
                        </Button>
                        <Button
                          icon={<CheckOutlined />}
                          disabled={ps.every((p) => p.wear.includes(today()))}
                          onClick={() => wear(look)}
                        >
                          Mark as Worn Today
                        </Button>
                      </div>
                    </div>
                  )}
                </section>
              </Splitter.Panel>
            </Splitter>
          )}
        </>
      )}

      <Modal
        width={880}
        destroyOnHidden
        open={!!queue}
        title={"Review pieces · " + (queue?.length || 0)}
        okText="Add to Wardrobe"
        okButtonProps={{
          disabled:
            !queue?.length || !!progress || queue.some((p) => !p.name.trim()),
        }}
        closable={!progress}
        cancelButtonProps={{ disabled: !!progress }}
        onCancel={() => {
          if (!progress && !cropping) {
            setSources([]);
            review(null);
          }
        }}
        onOk={async () => {
          if (
            await save(
              { items: [...queue, ...items], looks },
              queue.length + " pieces added",
            )
          ) {
            setSources([]);
            review(null);
            reset();
            nav("Wardrobe");
          }
        }}
      >
        {progress ? (
          <StatePanel type="loading">
            {progress.text}
            <Progress percent={progress.pct} />
          </StatePanel>
        ) : (
          <>
            {warning && <StatePanel type="error">{warning}</StatePanel>}
            <div className="row spread">
              <p>
                Details are filled in automatically. Tap a swatch to sample the
                photo.
              </p>
              <Button
                aria-label="Add missed piece"
                onClick={() => setCropping(true)}
                icon={<PlusOutlined />}
              >
                Add missed piece
              </Button>
            </div>
            <small>
              Formality 1–4 · sporty to formal. Warmth 1–3 · light to heavy.
            </small>
            {queue?.map((p, i) => (
              <div className="review" key={p.id}>
                {p.uncertain && (
                  <strong className="reviewFlag">Review type &amp; fit</strong>
                )}
                <div>
                  <Picture p={p} />
                  <small>Photo {p.sourceIndex}</small>
                  <Button
                    size="small"
                    onClick={() =>
                      showFit({ title: p.name, pieces: previewOutfit(p) })
                    }
                  >
                    Preview 3D
                  </Button>
                  <Button
                    size="small"
                    danger
                    onClick={() => review(queue.filter((x) => x !== p))}
                  >
                    Remove
                  </Button>
                </div>
                <QueueFields
                  p={p}
                  set={(v) => review(queue.map((x, j) => (i === j ? v : x)))}
                />
              </div>
            ))}
          </>
        )}
      </Modal>

      <Modal
        destroyOnHidden
        open={!!edit}
        width={780}
        title="Garment details"
        onCancel={() => open(null)}
        footer={null}
      >
        {edit && (
          <>
            <div className="details-help">
              Edit any suggestion. Your changes take priority on future scans.
            </div>
            <div className="review">
              <div>
                <Picture p={edit} />
                <b>{edit.wear.length} wears</b>
                <small>#{edit.id.slice(0, 6)}</small>
              </div>
              <Editor p={edit} set={open} />
            </div>
            <div className="row actions">
              <Button
                className="orchid-btn"
                onClick={() =>
                  showFit({ title: edit.name, pieces: previewOutfit(edit) })
                }
              >
                Preview in 3D
              </Button>
              {edit.photo && (
                <Button
                  loading={rescanning}
                  onClick={async () => {
                    scanBusy(true);
                    try {
                      const res = await identify({
                        photo: edit.photo,
                        singleOnly: true,
                      });
                      const suggestion = Array.isArray(res?.items)
                        ? res.items[0]
                        : res;
                      if (suggestion) {
                        open((active) =>
                          active?.id === edit.id
                            ? applyRescan(active, suggestion)
                            : active,
                        );
                      }
                      message.info(
                        "Suggestions refreshed. Your edits are preserved.",
                      );
                    } catch {
                      message.error(
                        "Local scan failed. You can still edit tags manually.",
                      );
                    } finally {
                      scanBusy(false);
                    }
                  }}
                >
                  Rescan locally
                </Button>
              )}
              {["Save changes", "Build OOTD Around This"].map((t, i) => (
                <Button
                  key={t}
                  type={i ? "primary" : "default"}
                  disabled={rescanning || !edit.name.trim()}
                  onClick={async () => {
                    if (
                      await save({
                        items: items.map((p) => (p.id === edit.id ? edit : p)),
                        looks,
                      })
                    ) {
                      reset();
                      open(null);
                      if (i) {
                        pin(edit.id);
                        explore(edit.id);
                        nav("OOTD");
                      }
                    }
                  }}
                >
                  {t}
                </Button>
              ))}
              <Popconfirm
                title="Remove garment and any looks containing it?"
                onConfirm={async () => {
                  if (
                    await save({
                      items: items.filter((p) => p.id !== edit.id),
                      looks: looks.filter((l) => !l.pieceIds.includes(edit.id)),
                    })
                  ) {
                    open(null);
                    pin("");
                    reset();
                  }
                }}
              >
                <Button danger>Remove</Button>
              </Popconfirm>
            </div>
            <h3>Best pairings</h3>
            <Pairs p={edit} {...{ items, o, open }} />
          </>
        )}
      </Modal>
      {cropping && sources.length > 0 && (
        <PieceCrop
          files={sources}
          close={() => setCropping(false)}
          add={(piece) => {
            review((old) => [fillDetails(piece), ...old]);
            setCropping(false);
            message.success("Piece added to review");
          }}
        />
      )}
      <Modal
        width={790}
        title={preview?.title}
        open={!!preview}
        destroyOnHidden
        footer={null}
        onCancel={() => showFit(null)}
      >
        {preview && (
          <>
            <Fitting3D
              pieces={
                preview.pieces || preview.pieceIds.map(find).filter(Boolean)
              }
            />
            {preview.pieces && (
              <small>
                Approximate fit. Neutral layers complete the preview.
              </small>
            )}
          </>
        )}
      </Modal>
    </main>
  );
}
