import { css } from "lit";

// Home Assistant theme variables only, so light/dark themes just work.
export const cardStyles = css`
  :host {
    display: block;
  }
  ha-card,
  .card {
    display: block;
    padding: 16px;
    box-sizing: border-box;
    background: var(--ha-card-background, var(--card-background-color, #1c1c1c));
    color: var(--primary-text-color, #e1e1e1);
    border-radius: var(--ha-card-border-radius, 12px);
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px 16px;
  }
  .title {
    font-size: 1.25rem;
    line-height: 1.3;
    font-weight: 500;
  }
  .now {
    margin-top: 2px;
    font-size: 0.95rem;
    color: var(--secondary-text-color, #9b9b9b);
  }
  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .seg {
    display: inline-flex;
    border: 1px solid var(--divider-color, #555);
    border-radius: 999px;
    overflow: hidden;
  }
  button {
    font: inherit;
    font-size: 0.9rem;
    color: var(--primary-text-color, #e1e1e1);
    background: transparent;
    border: 0;
    padding: 6px 14px;
    cursor: pointer;
    min-height: 34px;
  }
  button:hover:not([disabled]) {
    background: color-mix(in srgb, var(--primary-text-color, #fff) 10%, transparent);
  }
  button:focus-visible,
  summary:focus-visible,
  input:focus-visible {
    outline: 2px solid var(--primary-color, #03a9f4);
    outline-offset: 2px;
  }
  /* Inside the pill, or its clipping leaves a stray bar of the ring. */
  .seg button:focus-visible {
    outline-offset: -2px;
  }
  .seg button[aria-pressed="true"] {
    background: var(--primary-color, #03a9f4);
    color: var(--text-primary-color, #fff);
  }
  button.plain {
    border: 1px solid var(--divider-color, #555);
    border-radius: 999px;
  }
  button[disabled] {
    opacity: 0.5;
    cursor: default;
  }
  .chartwrap {
    position: relative;
    margin-top: 8px;
  }
  .state {
    padding: 28px 8px;
    text-align: center;
    color: var(--secondary-text-color, #9b9b9b);
  }
  .state.error {
    color: var(--error-color, #db4437);
  }
  .result {
    margin-top: 10px;
    padding: 12px 14px;
    border: 1px solid var(--divider-color, #555);
    border-radius: 10px;
    background: color-mix(in srgb, var(--primary-color, #03a9f4) 7%, transparent);
  }
  /* One line: the card shortens it step by step (h1, h2) before it lets it wrap (h3), see _fitHead. */
  .result .row1 {
    display: flex;
    flex-wrap: nowrap;
    white-space: nowrap;
    justify-content: space-between;
    align-items: center;
    gap: 6px 12px;
    font-size: 0.88rem;
    color: var(--secondary-text-color, #9b9b9b);
  }
  .result .range {
    color: var(--primary-text-color, #e1e1e1);
  }
  .metrics {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 22px;
    margin: 8px 0 4px;
  }
  .metric .value {
    font-size: 1.5rem;
    font-weight: 500;
    line-height: 1.2;
  }
  .metric .label {
    font-size: 0.78rem;
    color: var(--secondary-text-color, #9b9b9b);
  }
  .problems {
    margin-top: 10px;
    font-size: 0.85rem;
    color: var(--warning-color, #ffa600);
  }
  .problems ul,
  .state ul {
    margin: 0;
    padding-left: 18px;
    text-align: left;
  }
  /* ONE table for Add up and Compare (a row per series; Add up has a single "All" column group, Compare one per
     range), so switching only swaps the columns on the right. It takes the width of its content, left aligned:
     a name column stretched across a wide card makes the eye cross the screen to reach the numbers. */
  .result {
    box-sizing: border-box;
    width: fit-content;
    max-width: 100%;
    min-width: min(100%, 24rem);
  }
  .scroll {
    overflow-x: auto;
    overflow-y: hidden;
  }
  table.multi {
    border-collapse: collapse;
    margin: 8px 0 4px;
    font-size: 0.95rem;
  }
  table.multi.ranges {
    width: max-content;
  }
  table.multi th {
    font-weight: 500;
    font-size: 0.78rem;
    text-align: left;
    padding: 2px 10px 4px 0;
    color: var(--secondary-text-color, #9b9b9b);
    white-space: nowrap;
  }
  table.multi td {
    padding: 6px 10px 6px 0;
    border-top: 1px solid var(--divider-color, #555);
  }
  table.multi .num {
    text-align: right;
    white-space: nowrap;
  }
  table.multi th:last-child,
  table.multi td:last-child {
    padding-right: 0;
  }
  /* The name column stays put while the numbers scroll. */
  table.multi th.name,
  table.multi td.name {
    position: sticky;
    left: 0;
    z-index: 1;
    padding-right: 16px;
    background: color-mix(in srgb, var(--primary-color, #03a9f4) 7%, var(--ha-card-background, var(--card-background-color, #1c1c1c)));
  }
  .namebox {
    display: flex;
    align-items: center;
    min-width: 0;
  }
  .namebox .nm {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .namebox .dot,
  .namebox .badge,
  .namebox button.info {
    flex: none;
  }
  .namebox button.info {
    margin-left: 4px;
  }
  table.multi th.gstart,
  table.multi td.gstart {
    border-left: 1px solid var(--divider-color, #555);
    padding-left: 14px;
  }
  table.multi tr.groups th.gstart {
    font-size: 0.85rem;
    color: var(--primary-text-color, #e1e1e1);
    padding-bottom: 6px;
  }
  table.multi .dur {
    margin-left: 6px;
    color: var(--secondary-text-color, #9b9b9b);
  }
  /* Pills and dots. */
  .badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 18px;
    height: 18px;
    padding: 0 5px;
    margin-right: 8px;
    box-sizing: border-box;
    border-radius: 999px;
    font-size: 0.7rem;
    font-weight: 600;
    color: var(--text-primary-color, #fff);
    background: color-mix(in srgb, var(--primary-color, #03a9f4) 75%, transparent);
  }
  .badge.all {
    padding: 0 8px;
  }
  button.badge,
  button.badge:hover:not([disabled]) {
    min-height: 0;
    margin: 0 8px 0 0;
    border: 0;
    font-size: 0.7rem;
    cursor: default;
    background: color-mix(in srgb, var(--primary-color, #03a9f4) 75%, transparent);
  }
  table.fp button.badge:hover:not([disabled]),
  table[data-fit]:not([data-fit=""]) th button.badge:hover:not([disabled]) {
    cursor: pointer;
    background: var(--primary-color, #03a9f4);
  }
  button.dotbtn,
  button.dotbtn:hover:not([disabled]) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 22px;
    height: 22px;
    min-height: 22px;
    padding: 0;
    margin-right: 2px;
    border-radius: 50%;
    cursor: default;
    background: transparent;
  }
  table.fp button.dotbtn {
    margin-right: 0;
  }
  button.dotbtn .dot {
    margin-right: 0;
  }
  button.dotbtn.caution .dot {
    outline: 2px solid var(--warning-color, #ffa600);
    outline-offset: 2px;
  }

  /* --- fitting a result table to its card (the steps are chosen by the card, see _fitTable) --- */
  /* Every step has its variant in the markup; only the one in force is shown. */
  .h-s,
  .h-t,
  .rt-s,
  .nm-s,
  .n-b {
    display: none;
  }
  .shide {
    display: inline;
  }
  .namebox {
    max-width: var(--name-cap, 20rem);
  }
  /* 1: no lengths in the range heads; "Avg power" */
  table.fd .h-f {
    display: none;
  }
  table.fd .h-s {
    display: inline;
  }
  table.fd .dur {
    display: none;
  }
  /* 3: range times as "1:13-8:36 PM" */
  table.fr .rt-f,
  table.fr .nm-f {
    display: none;
  }
  table.fr .rt-s,
  table.fr .nm-s {
    display: inline;
  }
  /* 4: snugger: a little smaller type, tighter cells */
  table.fs {
    font-size: 0.85rem;
  }
  table.fs th {
    font-size: 0.72rem;
  }
  table.fs th,
  table.fs td {
    padding-right: 8px;
  }
  table.fs th:last-child,
  table.fs td:last-child {
    padding-right: 0;
  }
  table.fs th.name,
  table.fs td.name {
    padding-right: 6px;
  }
  table.fs th.gstart,
  table.fs td.gstart {
    padding-left: 8px;
  }
  /* 5: series names become their dots (the dot is a button: hover or tap names it) */
  table.fp .nm,
  table.fp .namebox button.info {
    display: none;
  }
  table.fp th.name .shide {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  .result.tight {
    padding-left: 10px;
    padding-right: 10px;
  }
  /* 6: range heads become their numbered pills */
  table.fq .rt {
    display: none;
  }
  table.fq th button.badge {
    margin-right: 0;
  }
  /* 7: the unit moves from the figures into the head; tiny heads */
  table.fu .h-s {
    display: none;
  }
  table.fu .h-t {
    display: inline;
  }
  table[data-uu].fu .u {
    display: none;
  }
  /* 8: fewer digits */
  table.ff .n {
    display: none;
  }
  table.ff .n-b {
    display: inline;
  }
  .seg.small button {
    min-height: 26px;
    padding: 2px 10px;
    font-size: 0.8rem;
  }
  .muted {
    color: var(--secondary-text-color, #9b9b9b);
  }
  .dot {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    margin-right: 8px;
  }
  .tag {
    font-size: 0.7rem;
    padding: 0 6px;
    border: 1px solid var(--divider-color, #555);
    border-radius: 999px;
    color: var(--secondary-text-color, #9b9b9b);
  }
  .note {
    margin-top: 4px;
    font-size: 0.8rem;
    color: var(--secondary-text-color, #9b9b9b);
  }
  .manual {
    margin-top: 8px;
  }
  .manual .mrow {
    display: flex;
    align-items: flex-start;
    gap: 10px;
  }
  .manual .pair {
    display: flex;
    flex: 1;
    flex-wrap: wrap;
    gap: 10px;
    min-width: 0;
  }
  .manual .mrow + .mrow {
    margin-top: 8px;
  }
  .manual .badge {
    margin: 26px 0 0;
  }
  .manual label {
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 0.78rem;
    color: var(--secondary-text-color, #9b9b9b);
  }
  .manual input {
    font: inherit;
    padding: 6px 8px;
    color: var(--primary-text-color, #e1e1e1);
    background: var(--secondary-background-color, #2a2a2a);
    border: 1px solid var(--divider-color, #555);
    border-radius: 6px;
    color-scheme: light dark;
  }
  .manual .err {
    margin-top: 6px;
    color: var(--error-color, #db4437);
    font-size: 0.82rem;
  }
  pre.debug {
    margin: 10px 0 0;
    padding: 10px;
    overflow: auto;
    max-height: 260px;
    font-size: 0.75rem;
    background: var(--secondary-background-color, #2a2a2a);
    border-radius: 6px;
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  @media (max-width: 480px) {
    ha-card:not(.compact),
    .card {
      padding: 12px;
    }
    .metric .value {
      font-size: 1.3rem;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    * {
      transition: none !important;
      animation: none !important;
    }
  }

  /* --- icon toolbar --- */
  button.icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 38px;
    height: 34px;
    min-height: 34px;
    padding: 0;
  }
  button.icon.plain {
    width: 34px;
    border-radius: 50%;
  }
  button.icon.plain[aria-pressed="true"] {
    background: var(--primary-color, #03a9f4);
    color: var(--text-primary-color, #fff);
    border-color: var(--primary-color, #03a9f4);
  }

  /* --- result panel: nothing is rendered until something is selected --- */
  .result {
    position: relative;
  }
  .row1 .left {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }
  .row1 .left,
  .row1 .actions {
    flex: none;
  }
  .row1 .r-s,
  .row1 .c-s,
  .row1.h1 .r-f,
  .row1.h2 .c-f {
    display: none;
  }
  .row1.h1 .r-s {
    display: inline;
  }
  .row1.h2 .c-s {
    display: inline-flex;
  }
  .row1.h2 button.clear {
    padding: 2px 6px;
  }
  .row1.h3,
  .row1.h3 .left {
    flex-wrap: wrap;
  }
  .row1.h3 .left,
  .row1.h3 .actions {
    flex: 0 1 auto;
  }
  .row1 .dur {
    color: var(--secondary-text-color, #9b9b9b);
  }
  button.clear {
    min-height: 28px;
    padding: 2px 12px;
    font-size: 0.82rem;
  }
  .row1 .actions {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  button.icon.add {
    width: 28px;
    height: 28px;
    min-height: 28px;
  }

  /* --- compact mode: a plain graph of a fixed height until it is touched --- */
  ha-card.compact {
    position: relative;
    height: 100%;
    padding: 8px;
  }
  .compact .chartwrap {
    margin-top: 0;
  }
  /* The toolbar floats over the strip above the plot. Hidden, it takes no clicks, but it can still be reached with Tab. */
  .compact .toolbar {
    position: absolute;
    top: 5px;
    right: 8px;
    z-index: 4;
    flex-wrap: nowrap;
    gap: 4px;
    border-radius: 999px;
    background: var(--ha-card-background, var(--card-background-color, #1c1c1c));
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.12s ease-out;
  }
  .compact:hover .toolbar,
  .compact:focus-within .toolbar,
  .compact.on .toolbar {
    opacity: 1;
    pointer-events: auto;
  }
  .compact .toolbar button.icon {
    width: 32px;
    height: 26px;
    min-height: 26px;
  }
  .compact .toolbar button.icon.plain {
    width: 26px;
  }
  .compact .toolbar button.icon svg {
    width: 16px;
    height: 16px;
  }
  /* The title sits in the strip above the plot, beside the unit: it costs no height. */
  .ctitle {
    position: absolute;
    top: 0;
    left: 54px;
    right: 60px;
    z-index: 1;
    overflow: hidden;
    font-size: 0.8rem;
    line-height: 16px;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--secondary-text-color, #9b9b9b);
    pointer-events: none;
  }
  /* Messages take the chart's place, or lie over it, so the height holds. */
  .compact .state {
    display: flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    height: var(--pm-chart-h, 168px);
    padding: 8px;
    overflow: auto;
  }
  .compact .state.empty {
    position: absolute;
    inset: 0;
    z-index: 1;
    height: auto;
    pointer-events: none;
  }
  .compact .problems {
    position: absolute;
    top: 34px;
    left: 62px;
    right: 12px;
    z-index: 2;
    margin: 0;
    padding: 4px 8px;
    border-radius: 6px;
    background: var(--secondary-background-color, #2a2a2a);
    pointer-events: none;
  }
  /* The result: one line where the time labels are (the chart leaves them out while it is there). */
  .result.strip {
    position: absolute;
    left: 0;
    right: 0;
    bottom: -5px;
    width: auto;
    min-width: 0;
    max-width: none;
    height: 26px;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: none;
    font-size: 0.82rem;
  }
  .strip .line {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 100%;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
    white-space: nowrap;
  }
  .strip .line::-webkit-scrollbar {
    display: none;
  }
  .strip .when {
    display: inline-flex;
    flex: none;
    gap: 6px;
    color: var(--secondary-text-color, #9b9b9b);
  }
  .strip .when .range {
    color: var(--primary-text-color, #e1e1e1);
  }
  .strip .m {
    flex: none;
  }
  .strip .m.main,
  .strip .chip .v {
    font-weight: 500;
  }
  .strip .chip .v.c {
    font-weight: 400;
    color: var(--secondary-text-color, #9b9b9b);
  }
  .strip .lbl,
  .strip .u4 {
    font-size: 0.72rem;
    color: var(--secondary-text-color, #9b9b9b);
  }
  .strip .u4 {
    display: none;
    flex: none;
  }
  /* Nothing here shrinks by itself: the card measures what is missing and decides what gives (see _fitStrip). */
  .strip .chips {
    display: flex;
    flex: none;
    align-items: center;
    gap: 10px;
  }
  .strip button.chip {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 5px;
    min-height: 22px;
    padding: 0 3px;
    border-radius: 6px;
    font-size: inherit;
  }
  .strip .chip .dot {
    flex: none;
    margin-right: 0;
  }
  .strip .chip.caution .dot {
    outline: 2px solid var(--warning-color, #ffa600);
    outline-offset: 2px;
  }
  .strip .chip .nm {
    flex: none;
    max-width: var(--nm-cap, none);
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--secondary-text-color, #9b9b9b);
  }
  .strip .chip .v {
    flex: none;
  }
  .strip button.info {
    flex: none;
    margin-left: -4px;
  }
  /* An (i) that only has the times is there only once the line has dropped them. */
  .strip .line:not(.f1) button.info.iw {
    display: none;
  }
  .strip .actions {
    display: inline-flex;
    flex: none;
    gap: 4px;
    margin-left: auto;
  }
  .strip .actions button.icon.plain {
    width: 24px;
    height: 24px;
    min-height: 24px;
  }
  .strip .actions button.icon svg {
    width: 14px;
    height: 14px;
  }
  /* What the line gives up when it is short of room, cheapest first (the card picks the level, see _fitStrip). */
  .strip .line.f1 .p1,
  .strip .line.f2 .p2,
  .strip .line.f2 .chip .nm,
  .strip .line.f3 .n,
  .strip .line.f4 .when,
  .strip .line.f5 .p4 {
    display: none;
  }
  .strip .line.f3 .n-b,
  .strip .line.f3 .u4 {
    display: inline;
  }
  .strip .line.f3,
  .strip .line.f3 .chips {
    gap: 6px;
  }
  /* Typed times: a small panel over the chart instead of a row under it. */
  .compact .manual {
    position: absolute;
    top: 34px;
    right: 8px;
    z-index: 5;
    box-sizing: border-box;
    max-width: calc(100% - 16px);
    max-height: calc(100% - 66px);
    margin: 0;
    padding: 8px 10px;
    overflow: auto;
    border: 1px solid var(--divider-color, #555);
    border-radius: 8px;
    background: var(--secondary-background-color, #2a2a2a);
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35);
  }
  .compact .manual input {
    padding: 4px 6px;
    background: var(--ha-card-background, var(--card-background-color, #1c1c1c));
  }

  /* --- (i) info icon and the shared tooltip behind it --- */
  button.info {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    min-height: 22px;
    padding: 0;
    border-radius: 50%;
    color: var(--secondary-text-color, #9b9b9b);
    vertical-align: middle;
  }
  button.info:hover,
  button.info:focus-visible {
    color: var(--primary-text-color, #e1e1e1);
  }
  button.info.caution {
    color: var(--warning-color, #ffa600);
  }
  .tip {
    position: absolute;
    z-index: 10;
    box-sizing: border-box;
    padding: 8px 10px;
    font-size: 0.8rem;
    line-height: 1.35;
    color: var(--primary-text-color, #e1e1e1);
    background: var(--secondary-background-color, #2a2a2a);
    border: 1px solid var(--divider-color, #555);
    border-radius: 8px;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35);
    pointer-events: none;
  }
  .tip.caution {
    border-color: var(--warning-color, #ffa600);
  }
  .tip div + div {
    margin-top: 4px;
  }
`;
