// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

const _1sec = 1000;
const _1min = 60 * _1sec;

const easyPower = 100; // W, the protocol fixes the recovery to 100 W for every rider
const spinSlope = 1;
const maxSlope = 5;

/**
 * RPO 1-12 FTP test by Giorgio Brambilla (GCN Italia) and Daniel Gotti et al.
 * FTP = 12 min power - 5 % of 1 min power
 * https://www.youtube.com/watch?v=iHKkELX6awc
 *
 * The source doesn't specify the recovery between the high cadence
 * accelerations, 45 sec is our choice.
 */
export default function generateRPO112Test(): string {
	return `
const steps = [
  { duration: ${7 * _1min},   load: { power: ${easyPower} }, message: 'Warmup: Easy' },
  { duration: ${15 * _1sec},  load: { slope: ${spinSlope} }, message: 'Warmup: High cadence 1/3' },
  { duration: ${45 * _1sec},  load: { power: ${easyPower} }, message: 'Warmup: Easy' },
  { duration: ${15 * _1sec},  load: { slope: ${spinSlope} }, message: 'Warmup: High cadence 2/3' },
  { duration: ${45 * _1sec},  load: { power: ${easyPower} }, message: 'Warmup: Easy' },
  { duration: ${15 * _1sec},  load: { slope: ${spinSlope} }, message: 'Warmup: High cadence 3/3' },
  { duration: ${2 * _1min},   load: { power: ${easyPower} }, message: 'Easy, 1 min all-out is next' },
  { duration: ${_1min},       load: { slope: ${maxSlope} },  message: '1 min all-out', split: true, measure: true },
  { duration: ${20 * _1min},  load: { power: ${easyPower} }, message: 'Recovery, 12 min all-out is next', split: true },
  { duration: ${12 * _1min},  load: { slope: ${maxSlope} },  message: '12 min all-out', split: true, measure: true },
];
const coolDown = { load: { power: ${easyPower} }, message: 'Cool-down', split: true };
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
  const [p1, p12] = steps.filter((step) => step.measure).map(averagePower);
  const ftp = p12 - 0.05 * p1;

  if (!(ftp > 0)) {
    return 'Inconclusive: not enough power data.';
  }
  return 'FTP: ' + Math.round(ftp) + ' W (1 min: ' + Math.round(p1) + ' W, 12 min: ' + Math.round(p12) + ' W)';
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
