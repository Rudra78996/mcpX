import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

const fixtureConfiguration = window.__MCPX_FIXTURE__;

class McpxShadowFixture extends HTMLElement {
  connectedCallback() {
    if (this.shadowRoot) return;
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>
        :host { display: block; }
        button { border: 1px solid #7157d9; border-radius: 8px; padding: 10px 13px; color: #fff; background: #7157d9; cursor: pointer; }
        output { display: block; margin-top: 10px; font: 12px ui-monospace, monospace; color: #40337e; }
      </style>
      <button id="shadow-button" data-testid="shadow-button">Run shadow action</button>
      <output id="shadow-output" data-testid="shadow-output">idle</output>
    `;
    root.querySelector("#shadow-button").addEventListener("click", () => {
      root.querySelector("#shadow-output").value = "shadow-clicked";
      this.dispatchEvent(
        new CustomEvent("fixture-shadow-action", { bubbles: true, composed: true }),
      );
    });
  }
}

if (!customElements.get("mcpx-shadow-fixture")) {
  customElements.define("mcpx-shadow-fixture", McpxShadowFixture);
}

function Zone({ code, title, description, children, className = "" }) {
  return (
    <section className={`zone ${className}`} data-zone={code}>
      <header className="zone__header">
        <span className="zone__code">{code}</span>
        <div>
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
      </header>
      <div className="zone__body">{children}</div>
    </section>
  );
}

function Output({ testId, children }) {
  return (
    <output className="result" data-testid={testId}>
      {children}
    </output>
  );
}

function App() {
  const [events, setEvents] = useState(["fixture-ready"]);
  const [clickCount, setClickCount] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const [controlled, setControlled] = useState("");
  const [controlledInputEvents, setControlledInputEvents] = useState(0);
  const [controlledChangeEvents, setControlledChangeEvents] = useState(0);
  const [editableText, setEditableText] = useState("Edit this sentence");
  const [submittedName, setSubmittedName] = useState("none");
  const [submission, setSubmission] = useState(null);
  const [choice, setChoice] = useState("alpha");
  const [checked, setChecked] = useState(false);
  const [radio, setRadio] = useState("one");
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [dropdownChoice, setDropdownChoice] = useState("none");
  const [delayedVisible, setDelayedVisible] = useState(false);
  const [visibilityTargetVisible, setVisibilityTargetVisible] = useState(false);
  const [delayCycle, setDelayCycle] = useState(0);
  const [route, setRoute] = useState(location.pathname);
  const [frameMessage, setFrameMessage] = useState("waiting");
  const modalRef = useRef(null);
  const controlledRef = useRef(null);

  const record = (event) => {
    setEvents((current) => [event, ...current].slice(0, 8));
  };

  useEffect(() => {
    setDelayedVisible(false);
    const timer = setTimeout(() => {
      setDelayedVisible(true);
      record("delayed-control-visible");
    }, 1_200);
    return () => clearTimeout(timer);
  }, [delayCycle]);

  useEffect(() => {
    const element = controlledRef.current;
    if (!element) return undefined;
    const handleChange = () => {
      setControlledChangeEvents((count) => count + 1);
    };
    element.addEventListener("change", handleChange);
    return () => element.removeEventListener("change", handleChange);
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setRoute(location.pathname);
      record(`history:${location.pathname}`);
    };
    const handleMessage = (event) => {
      if (event.data?.type === "mcpx-cross-origin-clicked") {
        setFrameMessage("cross-origin-clicked");
        record("cross-origin-message");
      }
    };
    const handleShadowAction = () => record("shadow-clicked");
    window.addEventListener("popstate", handlePopState);
    window.addEventListener("message", handleMessage);
    document.addEventListener("fixture-shadow-action", handleShadowAction);
    return () => {
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener("message", handleMessage);
      document.removeEventListener("fixture-shadow-action", handleShadowAction);
    };
  }, []);

  const navigateClientSide = () => {
    const nextPath = route === "/fixture-route-a" ? "/fixture-route-b" : "/fixture-route-a";
    history.pushState({ fixture: true }, "", nextPath);
    setRoute(nextPath);
    record(`navigate:${nextPath}`);
  };

  return (
    <main>
      <header className="lab-header">
        <div>
          <p className="eyebrow">mcpX / deterministic environment</p>
          <h1>Browser control lab</h1>
          <p className="lede">
            A stable interaction surface for rebuilding browser tools one behavior at a time.
          </p>
        </div>
        <div className="status-stamp" data-testid="fixture-status">
          <span className="status-stamp__dot" />
          fixture ready
        </div>
      </header>

      <div className="lab-grid">
        <div className="zones">
          <Zone
            code="A1"
            title="Direct actions"
            description="Ordinary click, link, and hover targets with visible outcomes."
          >
            <div className="control-row">
              <button
                data-testid="action-button"
                onClick={() => {
                  setClickCount((count) => count + 1);
                  record("action-button-clicked");
                }}
              >
                Increment counter
              </button>
              <a data-testid="normal-link" href="#navigation-zone">
                Jump to navigation
              </a>
              <div
                className="hover-target"
                data-testid="hover-target"
                tabIndex="0"
                onMouseEnter={() => {
                  setHovered(true);
                  record("hover-entered");
                }}
                onMouseLeave={() => setHovered(false)}
              >
                Hover target
              </div>
            </div>
            <Output testId="action-output">
              count={clickCount}; hover={hovered ? "entered" : "idle"}
            </Output>
          </Zone>

          <Zone
            code="B1"
            title="Text surfaces"
            description="Native form fields, editable content, and a React-controlled input."
          >
            <form
              id="fixture-form"
              data-testid="fixture-form"
              onSubmit={(event) => {
                event.preventDefault();
                setSubmittedName(name || "empty");
                setSubmission({
                  name,
                  notes,
                  controlled,
                  environment: choice,
                  archived: checked,
                  channel: radio,
                });
                record(
                  `form-submitted:${name}:${choice}:${checked ? "archived" : "current"}:${radio}`,
                );
              }}
            >
              <label>
                Name
                <input
                  data-testid="name-input"
                  name="name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Ada Lovelace"
                />
              </label>
              <label>
                Notes
                <textarea
                  data-testid="notes-textarea"
                  name="notes"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Multiline fixture text"
                />
              </label>
              <label>
                React-controlled input
                <input
                  ref={controlledRef}
                  data-testid="controlled-input"
                  value={controlled}
                  onInput={() =>
                    setControlledInputEvents((count) => count + 1)
                  }
                  onChange={(event) => {
                    setControlled(event.target.value);
                    record("controlled-input-changed");
                  }}
                  placeholder="Controlled value"
                />
              </label>
              <div>
                <span className="field-label">Contenteditable</span>
                <div
                  className="editable"
                  contentEditable
                  data-testid="editable"
                  role="textbox"
                  suppressContentEditableWarning
                  onInput={(event) =>
                    setEditableText(event.currentTarget.textContent || "")
                  }
                  onBlur={(event) => record(`editable:${event.currentTarget.textContent}`)}
                >
                  Edit this sentence
                </div>
              </div>
              <button type="submit" data-testid="submit-form">Save form</button>
            </form>
            <Output testId="controlled-output">
              controlled={controlled || "empty"}; notes={notes.length} chars;
              inputs={controlledInputEvents}; changes={controlledChangeEvents};
              editable={editableText}; submitted={submittedName}
            </Output>
            <Output testId="form-result">
              {submission
                ? `submitted / name=${submission.name}; notes=${submission.notes}; controlled=${submission.controlled}; environment=${submission.environment}; archived=${submission.archived}; channel=${submission.channel}`
                : "not submitted"}
            </Output>
          </Zone>

          <Zone
            code="B2"
            title="Choice controls"
            description="Select, checkbox, and radio controls report one combined state."
          >
            <div className="control-row">
              <label>
                Environment
                <select
                  data-testid="fixture-select"
                  form="fixture-form"
                  name="environment"
                  value={choice}
                  onChange={(event) => {
                    setChoice(event.target.value);
                    record(`environment:${event.target.value}`);
                  }}
                >
                  <option value="alpha">Alpha</option>
                  <option value="beta">Beta</option>
                  <option value="gamma">Gamma</option>
                </select>
              </label>
              <label className="inline-label">
                <input
                  data-testid="fixture-checkbox"
                  form="fixture-form"
                  name="archived"
                  type="checkbox"
                  checked={checked}
                  onChange={(event) => {
                    setChecked(event.target.checked);
                    record(`archived:${event.target.checked}`);
                  }}
                />
                Include archived
              </label>
              <fieldset>
                <legend>Channel</legend>
                <label className="inline-label">
                  <input
                    type="radio"
                    form="fixture-form"
                    name="channel"
                    value="one"
                    checked={radio === "one"}
                    onChange={() => setRadio("one")}
                  />
                  One
                </label>
                <label className="inline-label">
                  <input
                    data-testid="fixture-radio-beta"
                    type="radio"
                    form="fixture-form"
                    name="channel"
                    value="two"
                    checked={radio === "two"}
                    onChange={() => {
                      setRadio("two");
                      record("channel:two");
                    }}
                  />
                  Two
                </label>
              </fieldset>
            </div>
            <Output testId="choices-output">
              {choice} / {checked ? "checked" : "unchecked"} / {radio}
            </Output>
          </Zone>

          <Zone
            code="C1"
            title="Overlays"
            description="Native modal semantics and a custom dropdown with stable controls."
          >
            <div className="control-row">
              <button
                data-testid="open-modal"
                onClick={() => {
                  modalRef.current.showModal();
                  record("modal-opened");
                }}
              >
                Open modal
              </button>
              <div className="dropdown">
                <button
                  data-testid="dropdown-trigger"
                  aria-expanded={dropdownOpen}
                  onClick={() => setDropdownOpen((open) => !open)}
                >
                  Choose command
                </button>
                {dropdownOpen && (
                  <div className="dropdown__menu" role="menu">
                    {["inspect", "capture", "compare"].map((item) => (
                      <button
                        key={item}
                        role="menuitem"
                        data-testid={`dropdown-${item}`}
                        onClick={() => {
                          setDropdownChoice(item);
                          setDropdownOpen(false);
                          record(`dropdown:${item}`);
                        }}
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <Output testId="dropdown-output">selection={dropdownChoice}</Output>
            <dialog ref={modalRef} data-testid="fixture-modal">
              <h3>Deterministic modal</h3>
              <p>The close button always returns the dialog to its initial state.</p>
              <button
                data-testid="close-modal"
                onClick={() => {
                  modalRef.current.close();
                  record("modal-closed");
                }}
              >
                Close modal
              </button>
            </dialog>
          </Zone>

          <Zone
            code="D1"
            title="Nested scrolling"
            description="The violet target sits below the fold of an independently scrolling container."
          >
            <div className="nested-scroll" data-testid="nested-scroll">
              <p>Nested scroll start</p>
              {Array.from({ length: 8 }, (_, index) => (
                <div className="scroll-row" key={index}>inner row {index + 1}</div>
              ))}
              <button data-testid="nested-scroll-target">Nested scroll target</button>
            </div>
          </Zone>

          <Zone
            code="E1"
            title="Document boundaries"
            description="Open shadow DOM plus same-origin and cross-origin frame targets."
          >
            <div className="boundary-grid">
              <div>
                <span className="field-label">Open shadow root</span>
                <mcpx-shadow-fixture data-testid="shadow-host" />
              </div>
              <iframe
                title="Same-origin fixture"
                data-testid="same-origin-frame"
                src="/same-origin-frame.html"
              />
              <iframe
                title="Cross-origin fixture"
                data-testid="cross-origin-frame"
                src={`${fixtureConfiguration.crossOriginUrl}/cross-origin-frame.html`}
              />
            </div>
            <Output testId="frame-message-output">{frameMessage}</Output>
          </Zone>

          <Zone
            code="F1"
            title="Dynamic page state"
            description="Delayed insertion and History API navigation exercise waits and stale references."
          >
            <div className="control-row">
              <div data-testid="delayed-host">
                {delayedVisible ? (
                  <button
                    data-testid="delayed-button"
                    onClick={() => record("delayed-button-clicked")}
                  >
                    Delayed control
                  </button>
                ) : (
                  <span className="waiting">appears after 1200 ms</span>
                )}
              </div>
              <button
                data-testid="reset-delay"
                onClick={() => setDelayCycle((cycle) => cycle + 1)}
              >
                Restart delay
              </button>
              <button
                data-testid="start-visibility-transition"
                onClick={() => {
                  setVisibilityTargetVisible(false);
                  setTimeout(() => setVisibilityTargetVisible(true), 150);
                }}
              >
                Reveal hidden target
              </button>
              <button
                data-testid="visibility-target"
                hidden={!visibilityTargetVisible}
              >
                Visibility target
              </button>
            </div>
            <div className="navigation-row" id="navigation-zone">
              <button data-testid="spa-route-button" onClick={navigateClientSide}>
                Navigate client-side
              </button>
              <button data-testid="history-back-button" onClick={() => history.back()}>
                History back
              </button>
              <button data-testid="history-forward-button" onClick={() => history.forward()}>
                History forward
              </button>
              <Output testId="route-output">route={route}</Output>
            </div>
          </Zone>

          <Zone
            code="G1"
            title="Console signals"
            description="Each control emits a distinct message at a predictable severity."
          >
            <div className="control-row">
              <button
                data-testid="console-log"
                onClick={() => {
                  console.log("MCPX_FIXTURE_LOG");
                  record("console-log");
                }}
              >
                Emit log
              </button>
              <button
                data-testid="console-info"
                onClick={() => {
                  console.info("MCPX_FIXTURE_INFO");
                  record("console-info");
                }}
              >
                Emit info
              </button>
              <button
                data-testid="console-warning"
                onClick={() => {
                  console.warn("MCPX_FIXTURE_WARNING");
                  record("console-warning");
                }}
              >
                Emit warning
              </button>
              <button
                data-testid="console-error"
                onClick={() => {
                  console.error("MCPX_FIXTURE_ERROR");
                  record("console-error");
                }}
              >
                Emit error
              </button>
              <button
                data-testid="console-debug"
                onClick={() => {
                  console.debug("MCPX_FIXTURE_DEBUG");
                  record("console-debug");
                }}
              >
                Emit debug
              </button>
              <button
                data-testid="console-throw"
                onClick={() => {
                  setTimeout(() => {
                    throw new Error("MCPX_FIXTURE_THROWN");
                  }, 0);
                  record("console-throw");
                }}
              >
                Throw exception
              </button>
              <button
                data-testid="console-rejection"
                onClick={() => {
                  Promise.reject(new Error("MCPX_FIXTURE_REJECTION"));
                  record("console-rejection");
                }}
              >
                Reject promise
              </button>
            </div>
          </Zone>

          <Zone
            code="H1"
            title="Non-interactable states"
            description="Known negative cases for disabled and hidden element handling."
          >
            <div className="control-row">
              <button data-testid="disabled-button" disabled>Disabled action</button>
              <button data-testid="hidden-button" hidden>Hidden action</button>
              <span data-testid="visible-state-marker">visible sibling</span>
            </div>
          </Zone>

          <section className="page-distance" aria-label="Long page distance">
            <p>Long-page calibration lane</p>
            <div className="distance-line" />
            <button
              data-testid="page-bottom-target"
              onClick={() => record("page-bottom-clicked")}
            >
              Page bottom target
            </button>
          </section>
        </div>

        <aside className="event-ledger" aria-label="Fixture event ledger">
          <div className="event-ledger__heading">
            <span>Live event ledger</span>
            <button data-testid="clear-events" onClick={() => setEvents([])}>clear</button>
          </div>
          <ol data-testid="event-ledger">
            {events.length ? (
              events.map((event, index) => <li key={`${event}-${index}`}>{event}</li>)
            ) : (
              <li className="muted">no events</li>
            )}
          </ol>
          <a href="/fixture-manifest.json">Behavior manifest</a>
        </aside>
      </div>
    </main>
  );
}

createRoot(document.querySelector("#root")).render(<App />);
