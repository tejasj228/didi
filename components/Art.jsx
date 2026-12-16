"use client";
import React, { useId, useState } from "react";
import { C } from "../lib/illustrationPalette";
import { palette } from "../lib/engine";
import { PauseOutlined, CaretRightOutlined } from "@ant-design/icons";

const { ink, amber, purple, white, pink, yellow, blue, lime } = C;
const line = {
  stroke: ink,
  strokeWidth: 3,
  strokeLinejoin: "round",
  strokeLinecap: "round",
};

function Spark({ x, y, s = 1, c = yellow }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path
        className="wink"
        {...line}
        fill={c}
        d="M0 -23 Q3 -3 20 0 Q3 3 0 23 Q-3 3 -20 0 Q-3 -3 0 -23Z"
      />
    </g>
  );
}

export function WardrobeMark() {
  return (
    <svg width="42" viewBox="0 0 48 48" aria-hidden="true">
      <rect
        x="1.5"
        y="1.5"
        width="45"
        height="45"
        rx="13"
        fill={C.clayCard}
        stroke={C.purpleLight}
        strokeWidth="2"
      />
      <path
        d="M16 17a6 6 0 1 1 9 5l-3 2 15 9H7l15-9"
        fill="none"
        stroke={C.white}
        strokeWidth="3.2"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <circle cx="36" cy="13" r="4" fill={C.lime} />
    </svg>
  );
}

export function Smile() {
  return (
    <svg viewBox="-50 -50 100 100" aria-hidden="true" className="smile">
      <g {...line} fill={yellow}>
        {Array.from({ length: 10 }, (_, i) => (
          <ellipse
            key={i}
            transform={"rotate(" + i * 36 + ")"}
            cy="-27"
            rx="13"
            ry="20"
          />
        ))}
      </g>
      <circle r="32" fill={yellow} />
      <g fill={ink}>
        <ellipse cx="-10" cy="-6" rx="4" ry="10" />
        <ellipse cx="10" cy="-6" rx="4" ry="10" />
      </g>
      <path d="M-19 7Q0 34 19 7" {...line} fill="none" />
    </svg>
  );
}

export function Garment({ kind = 0, color = purple, stripes = false }) {
  const id = "g" + useId().replace(/:/g, "");
  const shape =
    "M55 18L79 11Q99 21 121 11L145 18L190 56L165 96L146 84L151 176Q100 187 49 176L54 84L35 96L10 56Z";
  return (
    <g {...line} fill={color}>
      {kind === 0 && (
        <>
          <clipPath id={id}>
            <path d={shape} />
          </clipPath>
          <path d={shape} />
          {stripes && (
            <g clipPath={"url(#" + id + ")"} stroke={purple} strokeWidth="9">
              {Array.from({ length: 8 }, (_, i) => (
                <path key={i} d={"M0 " + (36 + i * 19) + "h200"} />
              ))}
            </g>
          )}
          <path d="M78 12Q100 52 122 12L130 14Q102 70 70 14Z" fill={white} />
          <path
            d="M54 84L58 50M146 84L142 50M49 165Q100 175 150 165M17 51L43 90M183 51L157 90"
            fill="none"
          />
          {!stripes && (
            <g transform="translate(100 94)" fill={white}>
              {[0, 60, 120, 180, 240, 300].map((a) => (
                <ellipse
                  key={a}
                  transform={"rotate(" + a + ")"}
                  cy="-20"
                  rx="10"
                  ry="15"
                />
              ))}
              <circle r="15" fill={yellow} />
              <path d="M-5 -5v3M5 -5v3M-6 4q6 8 12 0" fill="none" />
            </g>
          )}
        </>
      )}
      {kind === 1 && (
        <>
          <path d="M49 9H151L174 185L111 190L98 79L86 190L25 185Z" />
          <path
            d="M48 22H152M97 23V78M107 23V51L97 58M44 52Q75 53 75 23M126 23Q126 52 155 52M27 173L87 178M110 178L172 173M66 8V25M134 8V25"
            fill="none"
          />
          <circle cx="100" cy="16" r="2" fill={ink} />
          <path stroke={white} d="M62 85L50 158M132 67L137 110" />
        </>
      )}
      {kind === 2 && (
        <>
          <path d="M67 20Q100 32 133 20L146 26V177H54V26Z" />
          <path
            fill={white}
            d="M54 26Q27 30 22 62L7 151L39 160L58 85ZM146 26Q173 30 178 62L193 151L161 160L142 85Z"
          />
          <path
            d="M66 21L77 10Q99 34 123 10L134 21Q100 60 66 21ZM54 161H146V178H54ZM10 151L40 160L37 172L7 164ZM190 151L160 160L163 172L193 164Z"
            fill={yellow}
          />
          <path d="M99 39V161M70 120L60 140M130 120L140 140" />
          {[55, 80, 105, 130, 150].map((y) => (
            <circle key={y} cx="93" cy={y} r="2" fill={white} />
          ))}
          <path
            d="M123 56L128 67L140 68L131 77L134 89L123 83L112 89L115 77L106 68L118 67Z"
            fill={yellow}
          />
        </>
      )}
      {kind === 3 && (
        <>
          <path d="M16 73Q40 99 79 63L132 102Q194 109 189 143H12Z" />
          <path
            d="M12 130H190V146H12ZM48 92Q61 119 133 109Q80 144 48 92Z"
            fill={white}
          />
          <path d="M91 73L78 87M104 83L92 96M118 92L106 105" />
        </>
      )}
      {kind === 4 && (
        <>
          <path d="M51 88Q53 -46 149 88" fill="none" strokeWidth="13" />
          <path d="M39 65H161L181 167Q100 184 19 167Z" />
          <path d="M39 65Q100 160 161 65" />
          <rect x="88" y="100" width="24" height="24" rx="6" fill={yellow} />
        </>
      )}
    </g>
  );
}

export function Picture({ p }) {
  if (!p) return null;
  return p.photo ? (
    <img src={p.photo} alt="" />
  ) : (
    <svg viewBox="-12 -12 224 224" aria-hidden="true">
      <Garment
        kind={["Top", "Bottom", "Outerwear", "Shoes", "Accessory"].indexOf(
          p.category,
        )}
        color={palette[p.colorName]?.hex || purple}
        stripes={p.pattern === "Striped"}
      />
    </svg>
  );
}

function Photo({ x, y, a, k, c, b, s = 1, i }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${a}) scale(${s})`}>
      <g className={"photo p" + i}>
        <rect x="-96" y="-108" width="200" height="234" rx="14" fill={ink} />
        <rect
          x="-100"
          y="-114"
          width="200"
          height="234"
          rx="18"
          fill={C.clayCard}
          stroke={C.purpleLight}
          strokeWidth="2.5"
        />
        <rect
          x="-86"
          y="-100"
          width="172"
          height="182"
          rx="12"
          fill={b}
          {...line}
        />
        <g transform="translate(-78 -86) scale(.78)">
          <Garment kind={k} color={c} />
        </g>
        <path
          d="M-80 100h49m10 0h10"
          stroke={C.white}
          strokeWidth="5"
          strokeLinecap="round"
          opacity="0.7"
        />
        <path
          d="M66 111L54 99C47 88 61 86 66 94C71 86 85 88 78 99Z"
          fill={pink}
          stroke={ink}
          strokeWidth="2"
        />
      </g>
    </g>
  );
}

export function WardrobeProcessGuide() {
  const [paused, pause] = useState(false);
  return (
    <figure className={paused ? "paused" : ""}>
      <div className="stage">
        <svg
          viewBox="0 0 520 380"
          role="img"
          aria-label="Drop clothing photos, scan tags, then combine pieces into an outfit"
        >
          <rect
            x="44"
            y="50"
            width="432"
            height="278"
            rx="28"
            stroke={C.purpleLight}
            strokeWidth="2.5"
            strokeDasharray="9 8"
            fill={C.purpleWash}
          />
          <g className="fan">
            <Photo
              x={143}
              y={188}
              a={-15}
              k={1}
              c={blue}
              b={yellow}
              s={0.93}
              i={1}
            />
            <Photo
              x={384}
              y={183}
              a={15}
              k={4}
              c={pink}
              b={lime}
              s={0.93}
              i={2}
            />
            <Photo
              x={263}
              y={172}
              a={-5}
              k={0}
              c={purple}
              b="#FFAFCC"
              s={1.12}
              i={3}
            />
          </g>
          <g className="gridScene">
            <Photo
              x={106}
              y={179}
              a={0}
              k={0}
              c={purple}
              b={pink}
              s={0.7}
              i={4}
            />
            <Photo
              x={259}
              y={179}
              a={0}
              k={1}
              c={blue}
              b={yellow}
              s={0.7}
              i={4}
            />
            <Photo
              x={412}
              y={179}
              a={0}
              k={4}
              c={pink}
              b={lime}
              s={0.7}
              i={4}
            />
          </g>
          <Spark x={76} y={58} s={1.42} />
          <Spark x={119} y={37} s={0.56} c={white} />
          <Spark x={445} y={312} s={1.23} />
          <Spark x={480} y={282} s={0.56} c={white} />
          <g className="scan">
            <path stroke={C.lime} strokeWidth="5" d="M27 0H493" />
            <path
              stroke={C.lime}
              opacity=".16"
              strokeWidth="28"
              d="M27 -14H493"
            />
          </g>
          {["30+ photos", "Color + Type", "OOTD Styled"].map((t, i) => (
            <g key={t} className={"phase f" + i}>
              <g transform="translate(259 320)">
                <rect
                  x="-106"
                  y="-24"
                  width="212"
                  height="48"
                  rx="24"
                  fill={C.lime}
                />
                <text
                  x={i === 2 ? 12 : 0}
                  y="7"
                  textAnchor="middle"
                  fontSize="20"
                  fontWeight="700"
                  fill={C.ink}
                >
                  {t}
                </text>
                {i === 2 && (
                  <path
                    className="check"
                    d="M-84 0l7 7 14-15"
                    stroke={C.ink}
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    fill="none"
                  />
                )}
              </g>
            </g>
          ))}
          <g className="fan">
            <g transform="translate(387 222) rotate(-12)">
              <path
                d="M0 0V72L19 55L34 86L51 78L36 47L63 46Z"
                {...line}
                strokeWidth="4"
                fill={white}
              />
            </g>
          </g>
        </svg>
        <button
          aria-label={paused ? "Play guide" : "Pause guide"}
          onClick={() => pause(!paused)}
        >
          {paused ? <CaretRightOutlined /> : <PauseOutlined />}
        </button>
      </div>
      <figcaption className="flow-steps">
        {["Upload", "Auto-tag", "Style"].map((t, i) => (
          <div key={t}>
            <span className={"phase f" + i} />
            <b>0{i + 1}</b>
            {t}
          </div>
        ))}
      </figcaption>
    </figure>
  );
}

export function StatePanel({ type, children }) {
  return (
    <div className="state" role="status">
      <svg viewBox="-80 -55 160 110" width="125" aria-hidden="true">
        <g {...line} fill={C.purpleLight}>
          {type === "error" ? (
            <>
              <path
                d="M-65 38L-36 9M-44 0L-13 31Q-51 56 -44 0ZM-34 4L-18 -12M-16 21L0 5"
                fill={purple}
              />
              <Spark x={24} y={-16} />
            </>
          ) : type === "empty" ? (
            [-23, 0, 23].map((a) => (
              <g key={a} transform={"rotate(" + a + " 0 47)"}>
                <rect x="-28" y="-40" width="56" height="80" rx="7" />
                <path d="M-6 -13a7 7 0 1 1 6 7L18 6H-18L0 -6" fill="none" />
              </g>
            ))
          ) : (
            <g className={type === "loading" ? "orbit" : ""}>
              <circle
                r="26"
                fill={C.purpleWash}
                stroke={purple}
                strokeWidth="7"
              />
              <path d="M21 21L41 41" strokeWidth="10" />
              {type === "none" && <path d="M-10 0H10" />}
            </g>
          )}
        </g>
      </svg>
      {children}
    </div>
  );
}

export function StampSuccessIllustration() {
  return (
    <svg viewBox="-60 -60 120 120" width="84" aria-hidden="true">
      {Array.from({ length: 8 }, (_, i) => (
        <g key={i} transform={"rotate(" + 45 * i + ")"}>
          <path
            className="burst"
            stroke={[purple, amber, C.green][i % 3]}
            strokeWidth="6"
            d="M0 -35V-53"
          />
        </g>
      ))}
      <g className="stamp" {...line} fill={C.green}>
        <circle r="28" />
        <path d="M-14 0L-5 10L15 -11" fill="none" strokeWidth="5" />
      </g>
    </svg>
  );
}
