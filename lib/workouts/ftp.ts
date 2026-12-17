// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

const _1min = 60 * 1000;

const minSlope = 1;
const maxSlope = 5;

/**
 * 20 min FTP test with a 5 min effort to clear out the anaerobic capacity.
 * FTP = 95 % of 20 min power
 */
export default function generateFTPTest(currentFTP: number): string {
	const ftp65 = Math.round(currentFTP * 0.65);

	return `
const steps = [
  { duration: ${10 * _1min}, load: { power: ${ftp65} },    message: 'Warmup: Easy' },
  { duration: ${_1min},      load: { slope: ${minSlope} }, message: 'Warmup: Fast pedaling 100 RPM 1/3' },
  { duration: ${_1min},      load: { slope: 0 },           message: 'Warmup: Recovery' },
  { duration: ${_1min},      load: { slope: ${minSlope} }, message: 'Warmup: Fast pedaling 100 RPM 2/3' },
  { duration: ${_1min},      load: { slope: 0 },           message: 'Warmup: Recovery' },
  { duration: ${_1min},      load: { slope: ${minSlope} }, message: 'Warmup: Fast pedaling 100 RPM 3/3' },
  { duration: ${5 * _1min},  load: { power: ${ftp65} },    message: 'Warmup: Easy, 5 min all-out is next' },
  { duration: ${5 * _1min},  load: { slope: ${maxSlope} }, message: 'Main: 5 min all-out', split: true, measure: true },
  { duration: ${10 * _1min}, load: { power: ${ftp65} },    message: 'Main: Recovery, 20 min all-out is next', split: true },
  { duration: ${20 * _1min}, load: { slope: ${maxSlope} }, message: 'Main: 20 min all-out', split: true, measure: true },
];
const coolDown = { load: { slope: 0 }, message: 'Cool-down', split: true };
const minCoolDown = ${_1min};

let end = 0;
for (const step of steps) {
  end += step.duration;
  step.end = end;
  step.energy = 0; // J * 1000
  step.measured = 0; // ms with power data
}

let prevStep;
let prevTime = 0;
let result;

function formatTime(ms) {
  const sec = Math.ceil(ms / 1000);
  return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
}

function averagePower(step) {
  // Don't give a misleading result if the power data was mostly missing.
  return step.measured >= 0.9 * step.duration ? step.energy / step.measured : NaN;
}

function getResult() {
  const [p5, p20] = steps.filter((step) => step.measure).map(averagePower);
  const ftp = 0.95 * p20;

  if (!(ftp > 0)) {
    return 'Inconclusive: not enough power data.';
  }
  const p5Text = p5 > 0 ? Math.round(p5) + ' W' : 'no data';
  return 'FTP: ' + Math.round(ftp) + ' W (5 min: ' + p5Text + ', 20 min: ' + Math.round(p20) + ' W)';
}

self.addEventListener('message', function(e) {
  const { data: msg } = e;

  // The measurement was made under the load that was set on the previous tick.
  if (prevStep && prevStep.measure && typeof msg.power === 'number') {
    const dt = msg.time - prevTime;
    prevStep.energy += msg.power * dt;
    prevStep.measured += dt;
  }
  prevTime = msg.time;

  const step = steps.find((s) => msg.time < s.end) || coolDown;
  const resp = { time: msg.time, ...step.load };

  if (step !== prevStep && step.split) {
    resp.doSplit = 'Time';
  }
  prevStep = step;

  if (step !== coolDown) {
    resp.message = step.message + ' (' + formatTime(step.end - msg.time) + ')';
    self.postMessage(resp);
    return;
  }

  if (!result) {
    result = getResult();
    resp.notes = result;
  }

  // Adaptive cool-down, ends when the rider stops pedaling
  if (msg.time < end + minCoolDown || msg.speed > 1.0) {
    resp.message = step.message + '. ' + result;
    self.postMessage(resp);
    return;
  }

  self.postMessage({ time: msg.time, doStop: result });
}, false);
`;
}
