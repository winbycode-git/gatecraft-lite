# GateCraft (Lite) — Digital Logic Simulator

An interactive fixed-grid digital logic simulator built in pure Vanilla HTML, CSS, and JavaScript. Supports placing and wiring logic gates (`AND`, `OR`, `NOT`, `XOR`, `NOR`, `Toggle Input`, `LED Output`), simulating feedback loops like an SR-Latch using a double-buffered tick engine, and persisting circuits via JSON export/import and `localStorage`.

## Live Demo & Screenshot

* **Live Demo:** https://winbycode-git.github.io/gatecraft-lite/
* **Screenshot:**

![GateCraft Demo](./screenshot.png)

## Features

* **Fixed-Grid DOM + SVG Workbench:** Snap-to-grid component placement, smooth dragging, click-to-wire SVG Bezier paths, and one-click wire/gate deletion.
* **Double-Buffered Tick Engine:** Evaluates all gates against the previous tick's wire states (`nextStates` buffer) before propagating outputs, simulating cyclic circuits like an SR-Latch without stack overflows.
* **Presets & Persistence:** Includes one-click **Load SR-Latch** and **Load Half Adder** presets, automatic `localStorage` saving, and JSON file export/import.

---

## README Questions

### Question 01
> **Open your `stepSimulation` function and walk me through two ticks of an SR-Latch using your actual variables. What would break in your code if you updated the wire values directly instead of using a second buffer?**

**1. Walkthrough of Two Ticks on an SR-Latch (`stepSimulation`)**
In our SR-Latch preset:
* `gate_1` (`INPUT` Set = `1`) feeds `gate_3_in_0` (`NOR` Q).
* `gate_2` (`INPUT` Reset = `0`) feeds `gate_4_in_1` (`NOR` Q̄).
* `gate_4` (`NOR` Q̄) feeds back into `gate_3_in_1`, and `gate_3` (`NOR` Q) feeds back into `gate_4_in_0`.

Suppose `gate_1` (`Set`) is flipped from `0` to `1` while `gate_3` (`Q`) was `0` and `gate_4` (`Q̄`) was `1`:
* **Tick 1:**
  1. `stepSimulation()` creates an empty `const nextStates = new Map()`.
  2. Reading **only existing wire values** via `getInputPinValue()`:
     * `gate_3` (`NOR`) reads `gate_3_in_0 = 1` (from Set) and `gate_3_in_1 = 1` (from `wire_3`, still at its previous value `1`). `evaluateGate('NOR', [1, 1])` evaluates to `0`, stored in `nextStates.set('gate_3', 0)`.
     * `gate_4` (`NOR`) reads `gate_4_in_0 = 0` (from `wire_4`, still `0`) and `gate_4_in_1 = 0` (from Reset). `evaluateGate('NOR', [0, 0])` evaluates to `1`, stored in `nextStates.set('gate_4', 1)`.
  3. After all gates have been read, the second loop calls `propagateFromGate(gateId, outputVal)` to write `nextStates` onto `wires` (`wire_4 = 0`, `wire_3 = 1`).
* **Tick 2:**
  1. Now suppose `gate_1` (`Set`) returns to `0` (`0, 0` hold state):
     * `gate_3` (`NOR`) reads `gate_3_in_0 = 0` and `gate_3_in_1 = 1` (propagated from Tick 1) → `nextStates.set('gate_3', 0)`.
     * `gate_4` (`NOR`) reads `gate_4_in_0 = 0` and `gate_4_in_1 = 0` → `nextStates.set('gate_4', 1)`.
  2. `propagateFromGate()` commits `Q = 0` and `Q̄ = 1`, cleanly latching the state across ticks.

**2. What Would Break Without the Second Buffer (`nextStates`)**
If `stepSimulation()` updated `wire.value` directly inside the first loop instead of buffering into `nextStates`, evaluation would become **order-dependent and race-prone within the same tick**: `gate_3` would overwrite `wire_4` mid-tick before `gate_4` even read its inputs for that tick. In symmetric loops (such as two cross-coupled `NOT` or `NOR` gates starting at `[0, 0]`), the first gate in `Map` iteration order would immediately mutate the second gate's input during the same step, breaking simultaneous clock edge semantics and causing non-deterministic oscillation.

```javascript
function stepSimulation() {
  const nextStates = new Map();

  for (const gate of gates.values()) {
    if (gate.type === 'INPUT') {
      nextStates.set(gate.id, gate.outputValue);
      continue;
    }
    const inputs = gate.inputPinIds.map((pinId) => getInputPinValue(pinId));
    nextStates.set(gate.id, evaluateGate(gate.type, inputs));
  }

  for (const [gateId, outputVal] of nextStates) {
    propagateFromGate(gateId, outputVal);
  }

  tickCount++;
  tickCountEl.textContent = String(tickCount);
  updateVisualStates();
}
```

---

### Question 02
> **When I delete a gate that has 3 wires attached, show me everything you clean up in your state and on the screen. Also, after I import a saved JSON file and place a new gate, how do you stop its ID from clashing with the imported ones?**

**1. Complete State & DOM Cleanup When Deleting a Gate (`deleteGate`)**
When `deleteGate(gateId)` runs on a gate with 3 attached wires:
1. **Pin Collection:** Builds `attachedPinIds = new Set([...gate.inputPinIds, ...gate.outputPinIds])` covering all input and output pins on that gate.
2. **In-Progress Wire Cancellation:** Checks if `pendingOutputPin` belongs to the deleted gate and calls `cancelPendingWire()` to remove any active dashed SVG preview path.
3. **Attached Wire Removal (State + SVG DOM):** Iterates over `wires.entries()`, finds all 3 wires where `fromPinId` or `toPinId` is in `attachedPinIds`, and calls `deleteWire(wireId, false)`—which removes each `<path id="wire_X">` element from `#wire-layer` and deletes `wireId` from the `wires` `Map`.
4. **Gate Removal (State + HTML DOM):** Removes `<div id="gate_X">` from `#node-layer`, deletes `gateId` from the `gates` `Map`, refreshes pin/wire highlights via `updateVisualStates()`, and persists the clean graph via `saveToLocalStorage()`.

```javascript
function deleteGate(gateId) {
  const gate = gates.get(gateId);
  if (!gate) return;

  const attachedPinIds = new Set([...gate.inputPinIds, ...gate.outputPinIds]);

  if (pendingOutputPin && attachedPinIds.has(pendingOutputPin.pinId)) {
    cancelPendingWire();
  }

  for (const [wireId, wire] of wires.entries()) {
    if (attachedPinIds.has(wire.fromPinId) || attachedPinIds.has(wire.toPinId)) {
      deleteWire(wireId, false);
    }
  }

  const el = document.getElementById(gateId);
  if (el) el.remove();

  gates.delete(gateId);
  updateVisualStates();
  saveToLocalStorage();
}
```

**2. Preventing ID Collisions After JSON Import (`syncIdCounterFromState`)**
Whenever `loadCircuitData(data)` imports a saved JSON circuit, it immediately calls `syncIdCounterFromState()`. That function scans all imported `gates` and `wires` keys, parses the numeric suffix after `_` (`parseInt(id.split('_')[1], 10)`), tracks the highest number (`maxNum`), and sets `idCounter = maxNum + 1`. Any new gate or wire created afterward via `generateId()` is guaranteed to receive a strictly higher ID than every imported item.

```javascript
function syncIdCounterFromState() {
  let maxNum = 0;
  for (const id of gates.keys()) {
    const n = parseInt(id.split('_')[1], 10);
    if (!Number.isNaN(n) && n > maxNum) maxNum = n;
  }
  for (const id of wires.keys()) {
    const n = parseInt(id.split('_')[1], 10);
    if (!Number.isNaN(n) && n > maxNum) maxNum = n;
  }
  idCounter = maxNum + 1;
}
```
