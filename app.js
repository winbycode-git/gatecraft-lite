(() => {
  const GRID_SIZE = 20;
  const STORAGE_KEY = 'gatecraft_lite_circuit_v1';
  const SVG_NS = 'http://w3.org';

  const GATE_SPECS = {
    INPUT: { label: 'SWITCH', inputs: 0, outputs: 1 },
    OUTPUT: { label: 'LED', inputs: 1, outputs: 0 },
    AND: { label: 'AND', inputs: 2, outputs: 1 },
    OR: { label: 'OR', inputs: 2, outputs: 1 },
    NOT: { label: 'NOT', inputs: 1, outputs: 1 },
    XOR: { label: 'XOR', inputs: 2, outputs: 1 },
    NOR: { label: 'NOR', inputs: 2, outputs: 1 }
  };

  const board = document.getElementById('board');
  const wireLayer = document.getElementById('wire-layer');
  const nodeLayer = document.getElementById('node-layer');
  const playPauseBtn = document.getElementById('play-pause-btn');
  const stepBtn = document.getElementById('step-btn');
  const speedSlider = document.getElementById('speed-slider');
  const speedLabel = document.getElementById('speed-label');
  const tickCountEl = document.getElementById('tick-count');
  const exportBtn = document.getElementById('export-btn');
  const importBtn = document.getElementById('import-btn');
  const importFileInput = document.getElementById('import-file');

  let gates = new Map();
  let wires = new Map();
  let idCounter = 1;
  let tickCount = 0;

  let isRunning = true;
  let ticksPerSecond = 5;
  let simTimer = null;

  let pendingOutputPin = null;
  let previewPath = null;
  let dragState = null;

  function generateId(prefix) {
    return `${prefix}_${idCounter++}`;
  }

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

  function snapToGrid(value) {
    return Math.round(value / GRID_SIZE) * GRID_SIZE;
  }

  function evaluateGate(type, inputs) {
    const a = inputs[0] ?? 0;
    const b = inputs[1] ?? 0;
    switch (type) {
      case 'AND':
        return a & b;
      case 'OR':
        return a | b;
      case 'NOT':
        return a ? 0 : 1;
      case 'XOR':
        return a ^ b;
      case 'NOR':
        return (a | b) ? 0 : 1;
      case 'OUTPUT':
        return a;
      default:
        return 0;
    }
  }

  function getInputPinValue(pinId) {
    let signal = 0;
    for (const wire of wires.values()) {
      if (wire.toPinId === pinId && wire.value === 1) {
        signal = 1;
        break;
      }
    }
    return signal;
  }

  function propagateFromGate(gateId, outputVal) {
    const gate = gates.get(gateId);
    if (!gate) return;
    gate.outputValue = outputVal;

    for (const outPinId of gate.outputPinIds) {
      for (const wire of wires.values()) {
        if (wire.fromPinId === outPinId) {
          wire.value = outputVal;
        }
      }
    }
  }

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

  function startSimulationLoop() {
    stopSimulationLoop();
    const intervalMs = Math.max(20, Math.round(1000 / ticksPerSecond));
    simTimer = setInterval(() => {
      if (isRunning) stepSimulation();
    }, intervalMs);
  }

  function stopSimulationLoop() {
    if (simTimer) {
      clearInterval(simTimer);
      simTimer = null;
    }
  }

  function createGate(type, x, y, presetId = null, initialVal = 0) {
    const spec = GATE_SPECS[type];
    if (!spec) return null;

    const id = presetId || generateId('gate');
    const inputPinIds = [];
    const outputPinIds = [];

    for (let i = 0; i < spec.inputs; i++) {
      inputPinIds.push(`${id}_in_${i}`);
    }
    for (let i = 0; i < spec.outputs; i++) {
      outputPinIds.push(`${id}_out_${i}`);
    }

    const gate = {
      id,
      type,
      x: snapToGrid(x),
      y: snapToGrid(y),
      inputPinIds,
      outputPinIds,
      outputValue: type === 'INPUT' ? initialVal : 0
    };

    gates.set(id, gate);
    renderGateElement(gate);
    return gate;
  }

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

  function createWire(fromPinId, toPinId, presetId = null) {
    if (!fromPinId || !toPinId || fromPinId === toPinId) return null;

    for (const existing of wires.values()) {
      if (existing.toPinId === toPinId) {
        deleteWire(existing.id, false);
      }
    }

    const fromGateId = fromPinId.split('_out_')[0];
    const fromGate = gates.get(fromGateId);
    const id = presetId || generateId('wire');

    const wire = {
      id,
      fromPinId,
      toPinId,
      value: fromGate ? fromGate.outputValue : 0
    };

    wires.set(id, wire);
    renderWireElement(wire);
    updateVisualStates();
    saveToLocalStorage();
    return wire;
  }

  function deleteWire(wireId, shouldSave = true) {
    const pathEl = document.getElementById(wireId);
    if (pathEl) pathEl.remove();
    wires.delete(wireId);
    if (shouldSave) {
      updateVisualStates();
      saveToLocalStorage();
    }
  }

  function getPinCoordinates(pinId) {
    const pinEl = document.querySelector(`[data-pin-id="${pinId}"]`);
    if (!pinEl) return { x: 0, y: 0 };
    const boardRect = board.getBoundingClientRect();
    const pinRect = pinEl.getBoundingClientRect();
    return {
      x: pinRect.left - boardRect.left + pinRect.width / 2,
      y: pinRect.top - boardRect.top + pinRect.height / 2
    };
  }

  function buildBezierPath(x1, y1, x2, y2) {
    const dx = Math.max(40, Math.abs(x2 - x1) * 0.5);
    return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
  }

  function renderWireElement(wire) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.id = wire.id;
    path.classList.add('wire-path');
    path.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteWire(wire.id, true);
    });
    wireLayer.appendChild(path);
    updateWireGeometry(wire);
  }

  function updateWireGeometry(wire) {
    const path = document.getElementById(wire.id);
    if (!path) return;
    const start = getPinCoordinates(wire.fromPinId);
    const end = getPinCoordinates(wire.toPinId);
    path.setAttribute('d', buildBezierPath(start.x, start.y, end.x, end.y));
  }

  function updateAllWireGeometries() {
    for (const wire of wires.values()) {
      updateWireGeometry(wire);
    }
  }

  function renderGateElement(gate) {
    const el = document.createElement('div');
    el.id = gate.id;
    el.className = 'gate-node';
    el.style.left = `${gate.x}px`;
    el.style.top = `${gate.y}px`;

    const header = document.createElement('div');
    header.className = 'gate-header';

    const idLabel = document.createElement('span');
    idLabel.textContent = gate.id.toUpperCase();

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'gate-del';
    delBtn.textContent = '×';
    delBtn.title = 'Delete Gate';
    delBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteGate(gate.id);
    });

    header.append(idLabel, delBtn);

    const body = document.createElement('div');
    body.className = 'gate-body';

    const title = document.createElement('div');
    title.className = 'gate-title';
    title.textContent = GATE_SPECS[gate.type].label;
    body.appendChild(title);

    if (gate.type === 'INPUT') {
      const sw = document.createElement('button');
      sw.type = 'button';
      sw.className = 'toggle-switch';
      sw.textContent = gate.outputValue ? '1' : '0';
      sw.addEventListener('pointerdown', (e) => e.stopPropagation());
      sw.addEventListener('click', (e) => {
        e.stopPropagation();
        gate.outputValue = gate.outputValue ? 0 : 1;
        propagateFromGate(gate.id, gate.outputValue);
        updateVisualStates();
        saveToLocalStorage();
      });
      body.appendChild(sw);
    } else if (gate.type === 'OUTPUT') {
      const led = document.createElement('div');
      led.className = 'led-bulb';
      body.appendChild(led);
    }

    el.append(header, body);

    const nodeHeight = 72;
    gate.inputPinIds.forEach((pinId, idx) => {
      const pin = document.createElement('div');
      pin.className = 'pin input-pin';
      pin.dataset.pinId = pinId;
      pin.dataset.pinKind = 'input';
      pin.style.left = '0px';
      const step = nodeHeight / (gate.inputPinIds.length + 1);
      pin.style.top = `${step * (idx + 1)}px`;
      pin.addEventListener('pointerdown', (e) => e.stopPropagation());
      pin.addEventListener('click', (e) => {
        e.stopPropagation();
        handlePinClick(pinId, 'input', pin);
      });
      el.appendChild(pin);
    });

    gate.outputPinIds.forEach((pinId, idx) => {
      const pin = document.createElement('div');
      pin.className = 'pin output-pin';
      pin.dataset.pinId = pinId;
      pin.dataset.pinKind = 'output';
      pin.style.left = '120px';
      const step = nodeHeight / (gate.outputPinIds.length + 1);
      pin.style.top = `${step * (idx + 1)}px`;
      pin.addEventListener('pointerdown', (e) => e.stopPropagation());
      pin.addEventListener('click', (e) => {
        e.stopPropagation();
        handlePinClick(pinId, 'output', pin);
      });
      el.appendChild(pin);
    });

    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const rect = el.getBoundingClientRect();
      dragState = {
        gate,
        el,
        offsetX: e.clientX - rect.left,
        offsetY: e.clientY - rect.top
      };
      el.setPointerCapture(e.pointerId);
    });

    el.addEventListener('pointermove', (e) => {
      if (!dragState || dragState.gate.id !== gate.id) return;
      const boardRect = board.getBoundingClientRect();
      const rawX = e.clientX - boardRect.left - dragState.offsetX;
      const rawY = e.clientY - boardRect.top - dragState.offsetY;
      gate.x = Math.max(0, Math.min(board.clientWidth - 120, snapToGrid(rawX)));
      gate.y = Math.max(0, Math.min(board.clientHeight - 80, snapToGrid(rawY)));
      el.style.left = `${gate.x}px`;
      el.style.top = `${gate.y}px`;
      updateAllWireGeometries();
    });

    el.addEventListener('pointerup', (e) => {
      if (!dragState || dragState.gate.id !== gate.id) return;
      el.releasePointerCapture(e.pointerId);
      dragState = null;
      saveToLocalStorage();
    });

    nodeLayer.appendChild(el);
  }

  function handlePinClick(pinId, kind, pinEl) {
    if (kind === 'output') {
      cancelPendingWire();
      pendingOutputPin = { pinId, el: pinEl };
      pinEl.classList.add('selected-pin');

      previewPath = document.createElementNS(SVG_NS, 'path');
      previewPath.classList.add('wire-preview');
      wireLayer.appendChild(previewPath);
      return;
    }

    if (kind === 'input' && pendingOutputPin) {
      createWire(pendingOutputPin.pinId, pinId);
      cancelPendingWire();
    }
  }

  function cancelPendingWire() {
    if (pendingOutputPin && pendingOutputPin.el) {
      pendingOutputPin.el.classList.remove('selected-pin');
    }
    pendingOutputPin = null;
    if (previewPath) {
      previewPath.remove();
      previewPath = null;
    }
  }

  board.addEventListener('pointermove', (e) => {
    if (!pendingOutputPin || !previewPath) return;
    const start = getPinCoordinates(pendingOutputPin.pinId);
    const boardRect = board.getBoundingClientRect();
    const mouseX = e.clientX - boardRect.left;
    const mouseY = e.clientY - boardRect.top;
    previewPath.setAttribute('d', buildBezierPath(start.x, start.y, mouseX, mouseY));
  });

  board.addEventListener('click', () => {
    cancelPendingWire();
  });

  function updateVisualStates() {
    for (const wire of wires.values()) {
      const path = document.getElementById(wire.id);
      if (path) {
        path.classList.toggle('high', wire.value === 1);
      }
      const fromPin = document.querySelector(`[data-pin-id="${wire.fromPinId}"]`);
      const toPin = document.querySelector(`[data-pin-id="${wire.toPinId}"]`);
      if (fromPin) fromPin.classList.toggle('high', wire.value === 1);
      if (toPin) toPin.classList.toggle('high', wire.value === 1);
    }

    for (const gate of gates.values()) {
      const el = document.getElementById(gate.id);
      if (!el) continue;

      const isHigh = gate.outputValue === 1;
      el.classList.toggle('high-node', isHigh);

      if (gate.type === 'INPUT') {
        const sw = el.querySelector('.toggle-switch');
        if (sw) {
          sw.classList.toggle('on', isHigh);
          sw.textContent = isHigh ? '1' : '0';
        }
      } else if (gate.type === 'OUTPUT') {
        const led = el.querySelector('.led-bulb');
        if (led) led.classList.toggle('on', isHigh);
      }

      for (const outPinId of gate.outputPinIds) {
        const outPin = el.querySelector(`[data-pin-id="${outPinId}"]`);
        if (outPin) outPin.classList.toggle('high', isHigh);
      }

      for (const inPinId of gate.inputPinIds) {
        const inPin = el.querySelector(`[data-pin-id="${inPinId}"]`);
        if (inPin) inPin.classList.toggle('high', getInputPinValue(inPinId) === 1);
      }
    }
  }

  function serializeCircuit() {
    return {
      version: 1,
      gates: Array.from(gates.values()),
      wires: Array.from(wires.values())
    };
  }

  function saveToLocalStorage() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(serializeCircuit()));
    } catch {}
  }

  function clearBoard(shouldSave = true) {
    cancelPendingWire();
    wireLayer.innerHTML = '';
    nodeLayer.innerHTML = '';
    gates.clear();
    wires.clear();
    tickCount = 0;
    tickCountEl.textContent = '0';
    if (shouldSave) saveToLocalStorage();
  }

  function loadCircuitData(data) {
    if (!data || !Array.isArray(data.gates) || !Array.isArray(data.wires)) return;
    clearBoard(false);

    for (const g of data.gates) {
      createGate(g.type, g.x, g.y, g.id, g.outputValue ?? 0);
    }

    for (const w of data.wires) {
      const wire = createWire(w.fromPinId, w.toPinId, w.id);
      if (wire) wire.value = w.value ?? 0;
    }

    syncIdCounterFromState();
    updateAllWireGeometries();
    updateVisualStates();
    saveToLocalStorage();
  }

  function loadSRLatchPreset() {
    loadCircuitData({
      version: 1,
      gates: [
        { id: 'gate_1', type: 'INPUT', x: 80, y: 100, outputValue: 1 },
        { id: 'gate_2', type: 'INPUT', x: 80, y: 320, outputValue: 0 },
        { id: 'gate_3', type: 'NOR', x: 320, y: 120, outputValue: 0 },
        { id: 'gate_4', type: 'NOR', x: 320, y: 300, outputValue: 1 },
        { id: 'gate_5', type: 'OUTPUT', x: 580, y: 120, outputValue: 0 },
        { id: 'gate_6', type: 'OUTPUT', x: 580, y: 300, outputValue: 1 }
      ],
      wires: [
        { id: 'wire_1', fromPinId: 'gate_1_out_0', toPinId: 'gate_3_in_0', value: 1 },
        { id: 'wire_2', fromPinId: 'gate_2_out_0', toPinId: 'gate_4_in_1', value: 0 },
        { id: 'wire_3', fromPinId: 'gate_4_out_0', toPinId: 'gate_3_in_1', value: 1 },
        { id: 'wire_4', fromPinId: 'gate_3_out_0', toPinId: 'gate_4_in_0', value: 0 },
        { id: 'wire_5', fromPinId: 'gate_3_out_0', toPinId: 'gate_5_in_0', value: 0 },
        { id: 'wire_6', fromPinId: 'gate_4_out_0', toPinId: 'gate_6_in_0', value: 1 }
      ]
    });
  }

  function loadHalfAdderPreset() {
    loadCircuitData({
      version: 1,
      gates: [
        { id: 'gate_1', type: 'INPUT', x: 80, y: 100, outputValue: 1 },
        { id: 'gate_2', type: 'INPUT', x: 80, y: 280, outputValue: 1 },
        { id: 'gate_3', type: 'XOR', x: 340, y: 100, outputValue: 0 },
        { id: 'gate_4', type: 'AND', x: 340, y: 280, outputValue: 1 },
        { id: 'gate_5', type: 'OUTPUT', x: 580, y: 100, outputValue: 0 },
        { id: 'gate_6', type: 'OUTPUT', x: 580, y: 280, outputValue: 1 }
      ],
      wires: [
        { id: 'wire_1', fromPinId: 'gate_1_out_0', toPinId: 'gate_3_in_0', value: 1 },
        { id: 'wire_2', fromPinId: 'gate_2_out_0', toPinId: 'gate_3_in_1', value: 1 },
        { id: 'wire_3', fromPinId: 'gate_1_out_0', toPinId: 'gate_4_in_0', value: 1 },
        { id: 'wire_4', fromPinId: 'gate_2_out_0', toPinId: 'gate_4_in_1', value: 1 },
        { id: 'wire_5', fromPinId: 'gate_3_out_0', toPinId: 'gate_5_in_0', value: 0 },
        { id: 'wire_6', fromPinId: 'gate_4_out_0', toPinId: 'gate_6_in_0', value: 1 }
      ]
    });
  }

  document.querySelectorAll('.add-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const type = btn.dataset.type;
      const offset = (gates.size % 8) * 20;
      createGate(type, 160 + offset, 120 + offset);
      saveToLocalStorage();
    });
  });

  playPauseBtn.addEventListener('click', () => {
    isRunning = !isRunning;
    playPauseBtn.textContent = isRunning ? 'Pause' : 'Play';
    playPauseBtn.classList.toggle('primary', isRunning);
  });

  stepBtn.addEventListener('click', () => {
    stepSimulation();
  });

  speedSlider.addEventListener('input', () => {
    ticksPerSecond = Number(speedSlider.value);
    speedLabel.textContent = `${ticksPerSecond} Hz`;
    startSimulationLoop();
  });

  document.getElementById('preset-sr').addEventListener('click', loadSRLatchPreset);
  document.getElementById('preset-ha').addEventListener('click', loadHalfAdderPreset);
  document.getElementById('clear-btn').addEventListener('click', () => clearBoard(true));

  exportBtn.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(serializeCircuit(), null, 2)], {
      type: 'application/json'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'gatecraft-circuit.json';
    a.click();
    URL.revokeObjectURL(url);
  });

  importBtn.addEventListener('click', () => {
    importFileInput.click();
  });

  importFileInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        loadCircuitData(parsed);
      } catch {}
    };
    reader.readAsText(file);
    importFileInput.value = '';
  });

  const savedRaw = localStorage.getItem(STORAGE_KEY);
  if (savedRaw) {
    try {
      loadCircuitData(JSON.parse(savedRaw));
    } catch {
      loadSRLatchPreset();
    }
  } else {
    loadSRLatchPreset();
  }

  startSimulationLoop();
})();
