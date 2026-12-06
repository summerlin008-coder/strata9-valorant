#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright-core'));
} catch {
  try {
    ({ chromium } = require('playwright'));
  } catch (err) {
    throw new Error(
      `Playwright is required for test:browser (install playwright-core in devDependencies): ${err.message}`
    );
  }
}

const LIVE_URL = process.env.STRATA9_URL || 'http://127.0.0.1:4197/';
const SCREENSHOT_DIR =
  process.env.SCREENSHOT_DIR ||
  path.resolve(process.cwd(), '.tmp/browser-regression-screenshots');

fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

function resolveBrowserExecutable() {
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

function makeGridUploadFixtures() {
  const g1Game = {
    id: 'g-1',
    sequenceNumber: 1,
    map: { name: 'ascent' },
    segments: [{ sequenceNumber: 1 }],
    teams: [
      {
        id: '79',
        name: 'Cloud9',
        side: 'defender',
        score: 0,
        players: [
          {
            id: '101',
            name: 'OXY',
            character: { id: 'jett' },
            alive: true,
            position: { x: 2000, y: -5000 },
          },
        ],
      },
      {
        id: '1079',
        name: 'Sentinels',
        side: 'attacker',
        score: 0,
        players: [
          {
            id: '201',
            name: 'zekken',
            character: { id: 'vyse' },
            alive: true,
            position: { x: 4000, y: -5000 },
          },
        ],
      },
    ],
  };
  const g2Game = {
    id: 'g-2',
    sequenceNumber: 2,
    map: { name: 'haven' },
    segments: [{ sequenceNumber: 1 }],
    teams: g1Game.teams,
  };
  const lateMapLines = [];
  for (let i = 0; i < 55; i++) {
    lateMapLines.push(
      JSON.stringify({
        occurredAt: new Date(Date.UTC(2025, 4, 1, 10, 0, i)).toISOString(),
        seriesId: '654321',
        events: [
          { id: `g1-${i}`, type: 'game-set-gameClock', seriesState: { games: [g1Game] } },
        ],
      })
    );
  }
  lateMapLines.push(
    JSON.stringify({
      occurredAt: '2025-05-01T10:02:00.000Z',
      seriesId: '654321',
      events: [
        {
          id: 'g2-s',
          type: 'series-started-game',
          target: { id: 'g-2' },
          seriesState: { games: [g1Game, g2Game] },
        },
      ],
    }),
    JSON.stringify({
      occurredAt: '2025-05-01T10:02:05.000Z',
      seriesId: '654321',
      events: [
        {
          id: 'g2-r',
          type: 'game-started-round',
          seriesState: { games: [g1Game, g2Game] },
        },
      ],
    }),
    JSON.stringify({
      occurredAt: '2025-05-01T10:02:15.000Z',
      seriesId: '654321',
      events: [
        {
          id: 'g2-f',
          type: 'round-ended-freezetime',
          seriesState: { games: [g1Game, g2Game] },
        },
      ],
    }),
    JSON.stringify({
      occurredAt: '2025-05-01T10:02:20.000Z',
      seriesId: '654321',
      events: [
        {
          id: 'g2-ab',
          type: 'player-used-ability',
          actor: { id: '201', state: { name: 'zekken', teamId: '1079' } },
          target: { id: 'shear' },
          seriesState: { games: [g1Game, g2Game] },
        },
      ],
    }),
    JSON.stringify({
      occurredAt: '2025-05-01T10:02:30.000Z',
      seriesId: '654321',
      events: [
        {
          id: 'g2-w',
          type: 'team-won-round',
          actor: { id: '1079' },
          seriesState: {
            games: [
              g1Game,
              {
                ...g2Game,
                finished: true,
                teams: [
                  { id: '79', score: 0 },
                  { id: '1079', score: 1 },
                ],
              },
            ],
          },
        },
      ],
    })
  );
  const lateSupLine = JSON.stringify({
    series_id: '654321',
    game_id: 'g-2',
    grid_event_id: 'g2-ab',
    in_grid: true,
    occurred_at: '2025-05-01T10:02:20.000Z',
    player_id: '201',
    ability: 'shear',
    interpolated: { position: { x: 4000, y: -5000, z: 0 }, view: { x: 0, y: 1, z: 0 } },
    quality: 'ok',
  });

  const makeSingleGame = (seriesId, teamBName, gameObj) =>
    [
      JSON.stringify({
        occurredAt: '2025-05-01T10:02:05.000Z',
        seriesId,
        events: [
          {
            id: `${seriesId}-r`,
            type: 'game-started-round',
            seriesState: {
              games: [
                {
                  ...gameObj,
                  teams: [
                    gameObj.teams[0],
                    { ...gameObj.teams[1], name: teamBName },
                  ],
                },
              ],
            },
          },
        ],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:02:15.000Z',
        seriesId,
        events: [
          {
            id: `${seriesId}-f`,
            type: 'round-ended-freezetime',
            seriesState: {
              games: [
                {
                  ...gameObj,
                  teams: [
                    gameObj.teams[0],
                    { ...gameObj.teams[1], name: teamBName },
                  ],
                },
              ],
            },
          },
        ],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:02:30.000Z',
        seriesId,
        events: [
          {
            id: `${seriesId}-w`,
            type: 'team-won-round',
            actor: { id: '1079' },
            seriesState: {
              games: [
                {
                  ...gameObj,
                  finished: true,
                  teams: [
                    { id: '79', score: 0 },
                    { id: '1079', name: teamBName, score: 1 },
                  ],
                },
              ],
            },
          },
        ],
      }),
    ].join('\n');

  const singleHavenG1 = makeSingleGame('654322', 'Sentinels', {
    ...g2Game,
    id: 'g-1',
    sequenceNumber: 1,
  });
  const distinctAscentG1 = makeSingleGame('991122', 'NRG Esports', g1Game);

  return {
    lateMapLines: lateMapLines.join('\n'),
    lateSupLine,
    singleHavenG1,
    distinctAscentG1,
  };
}

function attachErrorCollectors(page, label, consoleErrors, pageErrors, allowResourceAbort = false) {
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const txt = m.text();
    if (allowResourceAbort && txt.includes('Failed to load resource: net::ERR_FAILED')) return;
    consoleErrors.push(`[${label}] ${txt}`);
  });
  page.on('pageerror', (e) => pageErrors.push(`[${label}] ${String(e)}`));
}

async function run() {
  const executablePath = resolveBrowserExecutable();
  const browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    headless: true,
  });

  const consoleErrors = [];
  const pageErrors = [];
  const fixtures = makeGridUploadFixtures();

  const catProbeRes = await fetch(new URL('/api/grid/catalog', LIVE_URL)).catch(() => null);
  const catProbeJson = catProbeRes && catProbeRes.ok ? await catProbeRes.json().catch(() => null) : null;
  const hasLocalCatalog = Boolean(
    catProbeJson && catProbeJson.available === true && Array.isArray(catProbeJson.localMatches) && catProbeJson.localMatches.length > 0
  );

  try {
    // =========================================================================
    // 1. Desktop 1280x720 Geometry, Team-POV Enforcement & Film-Room Suite
    // =========================================================================
    const ctxDesk = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 2,
      acceptDownloads: true,
    });
    const page = await ctxDesk.newPage();
    attachErrorCollectors(page, 'desktop', consoleErrors, pageErrors);

    await page.goto(LIVE_URL, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1200);
    await page.locator('.climax-jump-btn').click();
    await page.waitForTimeout(450);
    await page.keyboard.press('Space');
    await page.waitForTimeout(250);

    const deskMetrics = await page.evaluate(() => {
      const docEl = document.documentElement;
      const topBar = document.querySelector('.top-bar');
      const logo = document.querySelector('.brand-logo');
      const canvasWrap = document.querySelector('.tactical-canvas-wrap');
      const legend = document.querySelector('.tactical-legend-strip');
      return {
        overflowX: docEl.scrollWidth > window.innerWidth,
        scrollWidth: docEl.scrollWidth,
        innerWidth: window.innerWidth,
        topBarHeight: topBar ? Math.round(topBar.getBoundingClientRect().height) : 0,
        logoW: logo ? Math.round(logo.getBoundingClientRect().width) : 0,
        logoH: logo ? Math.round(logo.getBoundingClientRect().height) : 0,
        canvasW: canvasWrap ? Math.round(canvasWrap.getBoundingClientRect().width) : 0,
        canvasH: canvasWrap ? Math.round(canvasWrap.getBoundingClientRect().height) : 0,
        legendOverflow: legend ? legend.scrollWidth > legend.clientWidth + 2 : false,
      };
    });

    assert.equal(deskMetrics.overflowX, false, `Desktop horizontal overflow: ${JSON.stringify(deskMetrics)}`);
    assert.ok(deskMetrics.topBarHeight <= 52, `Top bar too tall: ${deskMetrics.topBarHeight}`);
    assert.equal(deskMetrics.logoW, 32, 'Logo width must stay 32px');
    assert.equal(deskMetrics.logoH, 32, 'Logo height must stay 32px');
    assert.ok(deskMetrics.canvasH >= 405, `Desktop 720p map canvas too short: ${deskMetrics.canvasH}`);
    assert.equal(deskMetrics.legendOverflow, false, 'Legend strip must not overflow');

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'v5_1280x720_scout.png') });

    // Team-POV strict knowledge model verification across Live rosters, spotlight, resource bar & timeline
    await page.getByRole('tab', { name: 'Live' }).click();
    const trackBoxDesk = await page.locator('.timeline-track').boundingBox();
    assert.ok(trackBoxDesk, 'Timeline track must render on desktop');
    await page.mouse.click(trackBoxDesk.x + trackBoxDesk.width * 0.04, trackBoxDesk.y + trackBoxDesk.height / 2);
    await page.waitForTimeout(150);
    if ((await page.locator('.play-btn').textContent())?.includes('❚❚')) {
      await page.locator('.play-btn').click();
      await page.waitForTimeout(80);
    }

    // Scan canvas grid in ALL mode to collect clickable OPP player hover coordinates BEFORE choosing aligned spotlight + hover target
    const canvasBox = await page.locator('.tactical-canvas-wrap').boundingBox();
    assert.ok(canvasBox, 'Canvas bounding box missing');
    const oppHoverCandidates = [];
    for (let fy = 0.14; fy <= 0.86; fy += 0.04) {
      for (let fx = 0.14; fx <= 0.86; fx += 0.04) {
        const px = canvasBox.x + canvasBox.width * fx;
        const py = canvasBox.y + canvasBox.height * fy;
        await page.mouse.move(px, py);
        const oppTt = await page.evaluate(() => {
          const isOpp = Boolean(document.querySelector('.player-hover-tooltip .tooltip-team-dot.opp'));
          if (!isOpp) return null;
          return document.querySelector('.player-hover-tooltip .tooltip-title')?.textContent || null;
        });
        if (oppTt) {
          const shortName = oppTt.split('·')[0].trim();
          if (!oppHoverCandidates.some((c) => c.shortName === shortName)) {
            oppHoverCandidates.push({ x: px, y: py, title: oppTt, shortName });
          }
        }
      }
    }
    assert.ok(oppHoverCandidates.length > 0, 'Expected canvas hover in ALL mode to locate OPP player tokens');

    // Briefly check C9 POV to identify a guaranteed fog-hidden OPP candidate, then return to ALL Vision
    await page.keyboard.press('f');
    await page.waitForTimeout(120);
    const hiddenOppCandidate = await page.evaluate((cands) => {
      const fogNames = Array.from(
        document.querySelectorAll('.roster-team')[1]?.querySelectorAll('.roster-row.fog-hidden .roster-name') ?? []
      ).map((el) => (el.textContent || '').trim());
      return cands.find((c) => fogNames.some((fn) => fn.includes(c.shortName))) || null;
    }, oppHoverCandidates);
    assert.ok(hiddenOppCandidate, `Expected at least one hoverable OPP enemy to be fog-hidden in C9 POV (candidates=${JSON.stringify(oppHoverCandidates.map((c) => c.shortName))})`);
    const focusedOppNameRaw = hiddenOppCandidate.shortName;

    // Return to ALL mode (F -> OPP -> F -> ALL), focus THAT EXACT hidden enemy in spotlight, hover stationary over its token, then press F once!
    await page.keyboard.press('f');
    await page.keyboard.press('f');
    await page.waitForTimeout(120);
    const matchedOppRow = page
      .locator('.roster-team')
      .nth(1)
      .locator('.roster-row', { hasText: hiddenOppCandidate.shortName })
      .first();
    await matchedOppRow.click();
    await page.waitForTimeout(150);
    const spotlightHdr = (await page.locator('.player-spotlight-hud').textContent()) || '';
    assert.ok(
      spotlightHdr.includes(hiddenOppCandidate.shortName),
      `Expected spotlight on exact hidden enemy "${hiddenOppCandidate.shortName}", got "${spotlightHdr}"`
    );

    await page.mouse.move(hiddenOppCandidate.x, hiddenOppCandidate.y);
    await page.waitForTimeout(100);
    const hoveredBeforeF = await page.evaluate(() => document.querySelector('.player-hover-tooltip .tooltip-title')?.textContent || '');
    assert.ok(hoveredBeforeF.includes(hiddenOppCandidate.shortName), `Expected ALL-POV stationary hover before F key for "${hiddenOppCandidate.shortName}", got "${hoveredBeforeF}"`);

    await page.keyboard.press('f');
    await page.waitForTimeout(200);

    // Unconditionally assert BOTH spotlight AND stationary hover disappear WITHOUT moving mouse & clicking produces zero spotlight!
    assert.equal(await page.locator('.player-spotlight-hud').count(), 0, 'Switching to C9 POV via F must clear spotlight on that same hidden enemy');
    const leakedStationary = await page.evaluate((nm) => {
      const txt = document.querySelector('.player-hover-tooltip')?.textContent || '';
      return txt.includes(nm);
    }, hiddenOppCandidate.shortName);
    assert.equal(leakedStationary, false, `Stationary hover via F hotkey leaked hidden OPP enemy "${hiddenOppCandidate.shortName}" after C9 POV switch`);
    await page.mouse.click(hiddenOppCandidate.x, hiddenOppCandidate.y);
    await page.waitForTimeout(80);
    assert.equal(await page.locator('.player-spotlight-hud').count(), 0, 'Clicking hidden enemy coordinates in C9 POV must not open spotlight');
    await page.mouse.move(canvasBox.x + 8, canvasBox.y + 8);

    const c9PovAudit = await page.evaluate(() => {
      const oppRows = Array.from(document.querySelectorAll('.roster-team')[1]?.querySelectorAll('.roster-row') ?? []);
      const fogRows = oppRows.filter((el) => el.classList.contains('fog-hidden'));
      const anyDisabled = fogRows.every((el) => el.hasAttribute('disabled'));
      const hpTexts = fogRows.map((el) => el.querySelector('.roster-hp')?.textContent?.trim());
      const weaponTexts = fogRows.map((el) => el.querySelector('.roster-weapon')?.textContent?.trim());
      const oppResText = document.querySelectorAll('.resource-row')[1]?.querySelector('.res-meta')?.textContent?.trim() || '';
      const oppBannerChip = document.querySelector('.team-opp .live-metric-chip')?.textContent?.trim() || '';
      const oppEcoText = document.querySelector('.team-opp .eco-badge')?.textContent?.trim() || '';
      const headerSeriesText = document.querySelector('.series-title')?.textContent?.trim() || '';
      const wpSparkCount = document.querySelectorAll('.wp-spark-svg').length;
      const wpFogPillCount = document.querySelectorAll('.wp-fog-lock-pill').length;
      const climaxBtnCount = document.querySelectorAll('.climax-jump-btn').length;
      const unknownRoundPills = document.querySelectorAll('.round-pill.win-unknown').length;
      const visibleUpcoming = document.querySelectorAll('.event-log-list .event-row.upcoming').length;
      const spotlightCount = document.querySelectorAll('.player-spotlight-hud').length;
      return {
        fogCount: fogRows.length,
        anyDisabled,
        hpTexts,
        weaponTexts,
        oppResText,
        oppBannerChip,
        oppEcoText,
        headerSeriesText,
        wpSparkCount,
        wpFogPillCount,
        climaxBtnCount,
        unknownRoundPills,
        visibleUpcoming,
        spotlightCount,
      };
    });
    assert.ok(c9PovAudit.fogCount >= 1, `Expected unspotted enemies in C9 POV at round start (enemy ${focusedOppNameRaw}), got ${JSON.stringify(c9PovAudit)}`);
    assert.equal(c9PovAudit.anyDisabled, true, 'Unspotted OPP roster rows must be disabled');
    assert.ok(c9PovAudit.hpTexts.every((h) => h === '??'), `Unspotted enemy HP leaked: ${JSON.stringify(c9PovAudit.hpTexts)}`);
    assert.ok(c9PovAudit.weaponTexts.every((w) => w === 'IN FOG' || w?.startsWith('LKP ')), `Unspotted enemy weapon leaked: ${JSON.stringify(c9PovAudit.weaponTexts)}`);
    assert.ok(c9PovAudit.oppResText.includes('? rem') && c9PovAudit.oppResText.includes('? Orb'), `Opponent resource/orbs leaked in C9 POV: "${c9PovAudit.oppResText}"`);
    assert.ok(!c9PovAudit.oppBannerChip.includes('HP') && !c9PovAudit.oppBannerChip.includes('$'), `Top banner leaked OPP HP/loadout in C9 POV: "${c9PovAudit.oppBannerChip}"`);
    assert.equal(c9PovAudit.oppEcoText, '? BUY', `Expected masked enemy buy badge "? BUY" in C9 POV, got "${c9PovAudit.oppEcoText}"`);
    assert.equal(c9PovAudit.wpSparkCount, 0, 'C9 POV must hide omniscient WP sparkline');
    assert.equal(c9PovAudit.wpFogPillCount, 1, 'C9 POV must show live POV lock pill');
    assert.equal(c9PovAudit.climaxBtnCount, 0, 'C9 POV must hide Top Drama shortcut');
    assert.ok(c9PovAudit.unknownRoundPills >= 1, 'Unsettled/future round pills must mask outcomes in C9 POV');
    assert.equal(c9PovAudit.visibleUpcoming, 0, 'C9 POV must hide upcoming round events');
    assert.equal(c9PovAudit.spotlightCount, 0, 'Switching to C9 POV via F must clear spotlight on unspotted enemy');
    assert.equal(
      await page.locator('.timeline-track [role="button"], .timeline-track button').count(),
      0,
      'Slider role must not contain nested button descendants'
    );

    // Switch to OPP POV and verify C9 side is symmetrically gated, then opening Scout/Util auto-restores ALL Vision
    await page.getByRole('button', { name: 'OPP POV', exact: true }).click();
    await page.waitForTimeout(200);
    const oppPovC9FogCount = await page.locator('.roster-team').first().locator('.roster-row.fog-hidden').count();
    assert.ok(oppPovC9FogCount >= 1, `Expected C9 players hidden in OPP POV at round start, got ${oppPovC9FogCount}`);

    await page.getByRole('tab', { name: 'Util' }).click();
    await page.waitForTimeout(300);
    const povAfterUtil = await page.evaluate(() => document.querySelector('.pov-btn.active-all')?.textContent?.trim() || '');
    assert.equal(povAfterUtil, 'ALL', 'Switching to retrospective Util tab must auto-reset POV to ALL Vision');
    const utilCountsAllWin = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.cat-chip')).map((c) => c.textContent?.trim() || '')
    );
    const allChipAll = Number((utilCountsAllWin[0] || '').replace(/\D+/g, ''));
    const placeChipAll = Number((utilCountsAllWin[1] || '').replace(/\D+/g, ''));
    assert.ok(allChipAll > placeChipAll, `Expected All (${allChipAll}) > Placeable (${placeChipAll})`);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'v5_1280x720_util.png') });

    // Keyboard activation on Jump Proof button inside card must seek to exact proof round & time
    const jumpBtnCount = await page.locator('.intel-card .jump-proof-btn').count();
    assert.ok(jumpBtnCount > 0, 'Expected Util cluster Jump Proof buttons');
    const targetJumpBtn = page.locator('.intel-card .jump-proof-btn').nth(jumpBtnCount > 1 ? 1 : 0);
    const jumpAria = (await targetJumpBtn.getAttribute('aria-label')) || '';
    const proofMatch = jumpAria.match(/R(\d+)\s+@\s+(\d+(?:\.\d+)?)s/);
    assert.ok(proofMatch, `Expected Jump Proof aria-label with round/time, got "${jumpAria}"`);
    await targetJumpBtn.focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(180);
    if (proofMatch) {
      const expectedR = `R${proofMatch[1]}`;
      const expectedSec = Number(proofMatch[2]);
      const actualState = await page.evaluate(() => ({
        roundTxt: document.querySelector('.round-pill.active .pill-num')?.textContent?.trim() || '',
        clockTxt: document.querySelector('.time-current')?.textContent?.trim() || '',
      }));
      assert.equal(
        actualState.roundTxt.replace(/^★/, ''),
        expectedR,
        `Jump Proof failed to select exact round ${expectedR}, got "${actualState.roundTxt}"`
      );
      const [mm, ss] = actualState.clockTxt.split(':').map(Number);
      const actualSec = (mm || 0) * 60 + (ss || 0);
      assert.ok(
        Math.abs(actualSec - expectedSec) <= 0.1,
        `Jump Proof clock mismatch: expected ~${expectedSec}s, got ${actualSec}s ("${actualState.clockTxt}")`
      );
    }

    // Active Scout proof highlight clears cleanly when entering Fog POV and stays cleared on ALL return
    await page.getByRole('tab', { name: 'Scout' }).click();
    await page.waitForTimeout(150);
    await page.locator('.scout-rule-card .jump-proof-btn').first().click();
    await page.waitForTimeout(150);
    assert.equal(await page.locator('.scout-rule-card.active-proof').count(), 1, 'Expected active Scout rule highlight after Jump Proof');
    await page.locator('.pov-btn', { hasText: 'C9 POV' }).click();
    await page.waitForTimeout(120);
    await page.getByRole('tab', { name: 'Scout' }).click();
    await page.waitForTimeout(120);
    assert.equal(await page.locator('.scout-rule-card.active-proof').count(), 0, 'Entering Fog POV must clear highlightedZone/activeRuleId state');
    await page.getByRole('tab', { name: 'Util' }).click();
    await page.waitForTimeout(150);

    await page.locator('.intel-filter-row button', { hasText: '0-20s' }).click();
    await page.waitForTimeout(200);
    const utilCountsEarly = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.cat-chip')).map((c) => c.textContent?.trim() || '')
    );
    const allChipEarly = Number((utilCountsEarly[0] || '').replace(/\D+/g, ''));
    assert.ok(allChipEarly > 0 && allChipEarly < allChipAll, `Expected 0-20s All (${allChipEarly}) < All (${allChipAll})`);

    // Op tab + Jump Proof unconditional round AND timestamp seek verification
    await page.getByRole('tab', { name: 'Op' }).click();
    await page.waitForTimeout(350);
    const opJumpCount = await page.locator('.intel-card .jump-proof-btn').count();
    assert.ok(opJumpCount > 0, 'Expected Op Profiler Jump Proof buttons');
    const opJumpAria = (await page.locator('.intel-card .jump-proof-btn').first().getAttribute('aria-label')) || '';
    const opProofMatch = opJumpAria.match(/R(\d+)\s+@\s+(\d+(?:\.\d+)?)s/);
    assert.ok(opProofMatch, `Expected Op Jump Proof aria-label matching R<n> @ <t>s, got "${opJumpAria}"`);
    await page.locator('.intel-card .jump-proof-btn').first().click();
    await page.waitForTimeout(180);
    const opRoundTxt = (await page.locator('.round-pill.active .pill-num').textContent()) || '';
    assert.equal(
      opRoundTxt.trim().replace(/^★/, ''),
      `R${opProofMatch[1]}`,
      `Op Jump Proof failed to seek exact R${opProofMatch[1]}, got "${opRoundTxt}"`
    );
    const curTimeTxt = (await page.locator('.time-current').textContent())?.trim() || '';
    const tmParts = curTimeTxt.match(/^(\d+):(\d+(?:\.\d+)?)$/);
    assert.ok(tmParts, `Expected mm:ss.s current clock after Op jump, got "${curTimeTxt}"`);
    const actualSec = Number(tmParts[1]) * 60 + Number(tmParts[2]);
    assert.ok(
      Math.abs(actualSec - Number(opProofMatch[2])) <= 0.1,
      `Op Jump Proof timestamp mismatch: expected ~${opProofMatch[2]}s, got ${actualSec}s`
    );
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'v5_1280x720_op.png') });

    // Auto Tour Beat 1 -> 3 (including Beat 3 -> 5 direct skip + Beat 1..6 completion)
    await page.locator('.tour-btn').click();
    await page.waitForTimeout(450);
    const tourOverlap = await page.evaluate(() => {
      const bar = document.querySelector('.tour-narrator-bar');
      const canvas = document.querySelector('.tactical-canvas-wrap');
      if (!bar || !canvas) return { missing: true };
      const br = bar.getBoundingClientRect();
      const cr = canvas.getBoundingClientRect();
      return { missing: false, overlapsCanvas: br.top < cr.bottom - 1 };
    });
    assert.equal(tourOverlap.missing, false, 'Docked .tour-narrator-bar must render');
    assert.equal(tourOverlap.overlapsCanvas, false, 'Tour bar must never overlap map canvas');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'v5_1280x720_tour1.png') });

    await page.locator('.tour-step-btn').click();
    await page.waitForTimeout(200);
    await page.locator('.tour-step-btn').click();
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'v5_1280x720_tour3.png') });

    // Direct Beat 3 -> Beat 5 transition: auto-restores ALL Vision and opens Operator Profiler
    await page.locator('.tour-dot-pill').nth(4).click();
    await page.waitForTimeout(200);
    assert.equal(
      await page.getByRole('tab', { name: 'Op' }).getAttribute('aria-selected'),
      'true',
      'Beat 3 -> Beat 5 transition must select Op tab cleanly'
    );
    assert.equal(
      await page.locator('.pov-btn.active-all').count(),
      1,
      'Beat 3 -> Beat 5 transition must reset Fog POV to ALL Vision'
    );
    // Rewind cleanly back to Beat 3 to test Beat 3 -> 4 -> 5 -> 6 rapid cancel
    await page.locator('.tour-dot-pill').nth(2).click();
    await page.waitForTimeout(120);

    // Manually advance Beat 3 -> 4 -> 5 -> 6 and close immediately (<80ms) so Beat 6's pin timer MUST cancel cleanly
    await page.locator('.tour-step-btn').click();
    await page.waitForTimeout(80);
    await page.locator('.tour-step-btn').click();
    await page.waitForTimeout(80);
    await page.locator('.tour-step-btn').click();
    await page.waitForTimeout(30);
    await page.locator('.tour-close-x').click();
    await page.waitForTimeout(450);
    await page.getByRole('tab', { name: 'Brief' }).click();
    await page.waitForTimeout(150);
    assert.equal(await page.locator('.snapshot-card').count(), 0, 'Closing Beat 6 early must cancel tour pin timer (no phantom snapshot)');

    // Draw a user shape on Whiteboard before Tour Beat 6, jump straight from Beat 1 -> Beat 6, pin snapshot & preserve user drawing on stop!
    await page.locator('.wb-toggle').click();
    const wbBox = await page.locator('.tactical-canvas-wrap').boundingBox();
    assert.ok(wbBox, 'Canvas wrap bounding box missing');
    await page.mouse.move(wbBox.x + wbBox.width * 0.3, wbBox.y + wbBox.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(wbBox.x + wbBox.width * 0.45, wbBox.y + wbBox.height * 0.45);
    await page.mouse.up();
    await page.waitForTimeout(100);
    assert.equal(
      await page.locator('.wb-inline-strip button', { hasText: 'Undo' }).isDisabled(),
      false,
      'Expected drawn shape to enable Undo before Tour'
    );
    await page.locator('.wb-toggle').click();

    // Jump to Beat 5 and let the real Auto-Tour timer complete Beat 5 -> Beat 6 -> clean auto-close without calling stopTour
    await page.locator('.tour-btn').click();
    await page.waitForTimeout(180);
    await page.locator('.tour-dot-pill').nth(4).click();
    await page.waitForFunction(
      () => document.querySelectorAll('.tour-narrator-bar').length === 0 && document.querySelectorAll('.snapshot-card').length >= 1,
      null,
      { timeout: 11000 }
    );
    await page.getByRole('tab', { name: 'Brief' }).click();
    await page.waitForTimeout(150);
    const beat6SnapCount = await page.locator('.snapshot-card').count();
    assert.ok(beat6SnapCount >= 1, 'Uninterrupted Tour completion via Beat 5->6->end must pin demo whiteboard snapshot');
    const snapCap = (await page.locator('.snapshot-cap').first().textContent()) || '';
    assert.ok(/^R\d+\s+·\s+\d+\.\ds$/.test(snapCap.trim()), `Expected Beat 6 snapshot caption, got "${snapCap}"`);
    await page.locator('.wb-toggle').click();
    await page.waitForTimeout(100);
    assert.equal(
      await page.locator('.wb-inline-strip button', { hasText: 'Undo' }).isDisabled(),
      false,
      'User whiteboard shapes must be preserved after Tour ends'
    );
    const preservedWbPixels = await page.evaluate(() => {
      const c = document.querySelector('.whiteboard-canvas');
      const ctx = c ? c.getContext('2d') : null;
      if (!c || !ctx) return 0;
      const data = ctx.getImageData(0, 0, c.width, c.height).data;
      let nonZero = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] > 10) nonZero++;
      return nonZero;
    });
    assert.ok(preservedWbPixels > 20, `Expected preserved whiteboard drawing pixels after Tour stop, got ${preservedWbPixels}`);
    await page.locator('.wb-inline-strip button', { hasText: 'Clear' }).click();
    await page.locator('.wb-toggle').click();

    // Film-room bookmark (B hotkey) + unique Delete aria-label check + REAL Brief Markdown download verification
    await page.keyboard.press('b');
    await page.waitForTimeout(200);
    const composerTs = (await page.locator('.bm-comp-ts').textContent())?.trim() || '';
    await page.locator('.bm-note-input').fill('Regression check counter-wall');
    await page.locator('.bm-save-btn').click();
    await page.waitForTimeout(200);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(100);
    await page.keyboard.press('b');
    await page.waitForTimeout(150);
    await page.locator('.bm-note-input').fill('Second bookmark same round');
    await page.locator('.bm-save-btn').click();
    await page.waitForTimeout(200);
    const briefCount = await page.locator('.bookmark-card').count();
    assert.ok(briefCount >= 2, 'Coach bookmarks must appear in Brief reel');
    const delAriaNames = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.bookmark-card .snapshot-del-btn')).map((b) =>
        b.getAttribute('aria-label') || ''
      )
    );
    assert.equal(
      new Set(delAriaNames).size,
      delAriaNames.length,
      `Bookmark Delete aria-labels must be unique per bookmark, got: ${JSON.stringify(delAriaNames)}`
    );

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('.export-md-btn').click(),
    ]);
    assert.ok(download.suggestedFilename().endsWith('.md'), `Expected .md download, got ${download.suggestedFilename()}`);
    const dlPath = await download.path();
    assert.ok(dlPath, 'Downloaded dossier temp path missing');
    const dlContent = fs.readFileSync(dlPath, 'utf8');
    assert.ok(
      dlContent.includes('# Strata9 Head-Coach Dossier') &&
        dlContent.includes('Regression check counter-wall') &&
        /\*\*\[[^\]]+\]\s+R\d+\s+@\s+\d+:\d{2}\.\d{3}\*\*\s+\(Score\s+[^)]+WP\s+\d+%\)/.test(dlContent),
      `Exported Markdown missing expected header/timestamp/score/WP metadata (composer="${composerTs}")`
    );

    // Fog POV null-WP bookmark -> stays in Live Fog tab, Brief .md omits WP token, and Delete removes ONLY the card cleanly
    await page.locator('.pov-btn', { hasText: 'C9 POV' }).click();
    await page.waitForTimeout(120);
    await page.keyboard.press('b');
    await page.waitForTimeout(150);
    await page.locator('.bm-note-input').fill('Fog blind bookmark');
    await page.locator('.bm-save-btn').click();
    await page.waitForTimeout(180);
    assert.equal(
      await page.getByRole('tab', { name: 'Live' }).getAttribute('aria-selected'),
      'true',
      'Saving bookmark inside Fog POV must stay on Live tab without forcing Brief leak'
    );
    await page.getByRole('tab', { name: 'Brief' }).click();
    await page.waitForTimeout(150);
    const [fogDl] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('.export-md-btn').click(),
    ]);
    const fogDlPath = await fogDl.path();
    assert.ok(fogDlPath, 'Fog dossier download path missing');
    const fogMd = fs.readFileSync(fogDlPath, 'utf8');
    const fogBmLine = fogMd.split('\n').find((l) => l.includes('Fog blind bookmark')) || '';
    assert.ok(fogBmLine.length > 0, 'Fog bookmark must appear in exported Brief .md');
    assert.ok(
      /\*\*\[[^\]]+\]\s+R\d+\s+@\s+\d+:\d{2}\.\d{3}\*\*\s+\(Score\s+[^)]+\)/.test(fogBmLine),
      `Fog bookmark Markdown line missing exact timestamp/score metadata: "${fogBmLine}"`
    );
    assert.equal(/\bWP\b/i.test(fogBmLine), false, `Fog bookmark leaked WP token in .md line:\n${fogBmLine}`);
    const fogCardCountBefore = await page.locator('.bookmark-card').count();
    await page.locator('.bookmark-card', { hasText: 'Fog blind bookmark' }).locator('.snapshot-del-btn').click();
    await page.waitForTimeout(120);
    const fogCardCountAfter = await page.locator('.bookmark-card').count();
    assert.equal(fogCardCountAfter, fogCardCountBefore - 1, 'Delete button on Brief bookmark card must decrement bookmark count by 1');
    assert.equal(
      await page.locator('.bookmark-card', { hasText: 'Regression check counter-wall' }).count(),
      1,
      'Deleting one specific bookmark must leave sibling bookmarks intact'
    );

    // Shortcuts modal fits inside 1280x720 viewport & blocks non-Escape hotkeys (B / Space)
    await page.locator('.shortcuts-btn').click();
    await page.waitForTimeout(200);
    await page.keyboard.press('b');
    await page.waitForTimeout(100);
    assert.equal(await page.locator('.bookmark-composer-bar').count(), 0, 'Global hotkeys must not fire while ShortcutsModal is open');
    const modalClipped = await page.evaluate(() => {
      const modal = document.querySelector('.shortcuts-modal');
      const rows = Array.from(document.querySelectorAll('.shortcut-row'));
      if (!modal || rows.length === 0) return true;
      const mr = modal.getBoundingClientRect();
      const last = rows[rows.length - 1].getBoundingClientRect();
      return last.bottom > mr.bottom + 2 || last.bottom > window.innerHeight + 1;
    });
    assert.equal(modalClipped, false, 'ShortcutsModal last row must fit cleanly on 1280x720');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'v5_1280x720_shortcuts.png') });
    await page.keyboard.press('Escape');

    // Bilingual ZH check
    await page.locator('.lang-toggle-btn').click();
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false, 'Chinese mode must not overflow 1280x720');
    await page.locator('.lang-toggle-btn').click();

    // Delayed auto-load race condition test with explicit non-empty catalog check
    if (hasLocalCatalog) {
      const ctxRace = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      const racePage = await ctxRace.newPage();
      attachErrorCollectors(racePage, 'race', consoleErrors, pageErrors);
      let releaseCatalog;
      const catalogReleasedGate = new Promise((res) => {
        releaseCatalog = res;
      });
      await racePage.route('**/api/grid/catalog', async (route) => {
        await catalogReleasedGate;
        await route.continue();
      });
      const catalogResponsePromise = racePage.waitForResponse(
        (res) => res.url().includes('/api/grid/catalog') && res.status() === 200
      );
      await racePage.goto(LIVE_URL, { waitUntil: 'domcontentloaded' });
      await racePage.getByRole('button', { name: 'Haven' }).click();
      await racePage.waitForTimeout(150);
      releaseCatalog();
      const catRes = await catalogResponsePromise;
      const catJson = await catRes.json();
      assert.ok(
        catJson.available === true && Array.isArray(catJson.localMatches) && catJson.localMatches.length > 0,
        'Catalog race check requires nonempty local GRID catalog'
      );
      await racePage.waitForTimeout(350);
      const activeTitle = await racePage.locator('.series-title').textContent();
      const isHavenActive = await racePage.locator('.map-btn.active').textContent();
      assert.ok(
        activeTitle?.includes('Sentinel Protocol') && isHavenActive?.trim() === 'Haven',
        `Delayed auto-load overwrote manual Haven choice: got "${activeTitle}" / "${isHavenActive}"`
      );
      await ctxRace.close();
    }
    await ctxDesk.close();

    // =========================================================================
    // 2. Mobile 390x844 Touch Layout & Local-Only Event Scrolling Audit
    // =========================================================================
    const ctxMob = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      hasTouch: true,
    });
    const mPage = await ctxMob.newPage();
    mPage.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(`[mobile] ${m.text()}`);
    });
    mPage.on('pageerror', (e) => pageErrors.push(`[mobile] ${String(e)}`));

    await mPage.goto(LIVE_URL, { waitUntil: 'networkidle' });
    await mPage.waitForTimeout(1200);
    await mPage.locator('.climax-jump-btn').click();
    await mPage.waitForTimeout(400);
    await mPage.keyboard.press('Space');
    await mPage.evaluate(() => window.scrollTo(0, 0));
    await mPage.waitForTimeout(250);

    const mobMetrics = await mPage.evaluate(() => {
      const docEl = document.documentElement;
      const canvasWrap = document.querySelector('.tactical-canvas-wrap');
      const scrubber = document.querySelector('.scrubber-panel');
      const topBtns = Array.from(document.querySelectorAll('.top-controls button'));
      const stageBtns = Array.from(document.querySelectorAll('.map-stage-bar button'));
      const outBtns = topBtns.filter((b) => b.getBoundingClientRect().right > window.innerWidth + 1);
      const outStageBtns = stageBtns.filter((b) => b.getBoundingClientRect().right > window.innerWidth + 1);
      const legend = document.querySelector('.tactical-legend-strip');
      return {
        overflowX: docEl.scrollWidth > window.innerWidth,
        scrollWidth: docEl.scrollWidth,
        innerWidth: window.innerWidth,
        canvasW: canvasWrap ? Math.round(canvasWrap.getBoundingClientRect().width) : 0,
        canvasH: canvasWrap ? Math.round(canvasWrap.getBoundingClientRect().height) : 0,
        scrubberW: scrubber ? Math.round(scrubber.getBoundingClientRect().width) : 0,
        outBtnCount: outBtns.length,
        outStageBtnCount: outStageBtns.length,
        legendOverflow: legend ? legend.scrollWidth > legend.clientWidth + 2 : false,
      };
    });

    assert.equal(mobMetrics.overflowX, false, `Mobile horizontal overflow: ${JSON.stringify(mobMetrics)}`);
    assert.ok(mobMetrics.canvasW >= 340, `Mobile map width must be >= 340px (DESIGN.md), got ${mobMetrics.canvasW}`);
    assert.ok(mobMetrics.canvasH >= 340, `Mobile map height must be >= 340px (DESIGN.md), got ${mobMetrics.canvasH}`);
    assert.ok(
      Math.abs(mobMetrics.canvasW - mobMetrics.canvasH) <= 2,
      `Mobile map canvas must stay square, got ${mobMetrics.canvasW}x${mobMetrics.canvasH}`
    );
    assert.ok(mobMetrics.scrubberW >= 340, `Mobile scrubber width must be >= 340px, got ${mobMetrics.scrubberW}`);
    assert.equal(mobMetrics.outBtnCount, 0, 'Mobile header buttons must all stay inside 390px viewport');
    assert.equal(mobMetrics.outStageBtnCount, 0, 'Mobile stage toolbar buttons must wrap cleanly inside 390px viewport');
    assert.equal(mobMetrics.legendOverflow, false, 'Mobile legend must wrap cleanly without horizontal overflow');

    await mPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'v5_390x844_top.png') });

    // Switch to Live tab, seek to 0s, scroll window to top, scrub to 72% -> internal-only scroll
    await mPage.getByRole('tab', { name: 'Live' }).click();
    await mPage.locator('.event-row').first().click();
    await mPage.waitForTimeout(150);
    await mPage.evaluate(() => {
      const list = document.querySelector('.event-log-list');
      if (list) list.scrollTop = 0;
      window.scrollTo(0, 0);
    });
    const evBefore = await mPage.locator('.event-row.current-ev').first().textContent();
    const trackBox = await mPage.locator('.timeline-track').boundingBox();
    assert.ok(trackBox, 'Timeline track must render on mobile');
    await mPage.mouse.click(trackBox.x + trackBox.width * 0.72, trackBox.y + trackBox.height / 2);
    await mPage.waitForTimeout(250);

    const mobileLiveState = await mPage.evaluate(() => {
      const list = document.querySelector('.event-log-list');
      const cur = document.querySelector('.event-row.current-ev');
      const cRect = list ? list.getBoundingClientRect() : null;
      const iRect = cur ? cur.getBoundingClientRect() : null;
      const activeVisible = Boolean(
        cRect &&
          iRect &&
          iRect.top >= cRect.top - 2 &&
          iRect.bottom <= cRect.bottom + 2
      );
      return {
        windowScrollY: window.scrollY,
        listScrollTop: list ? list.scrollTop : 0,
        evAfter: cur ? cur.textContent : '',
        activeVisible,
      };
    });
    assert.notEqual(mobileLiveState.evAfter, evBefore, 'Expected active Live log row to change after seeking');
    assert.ok(
      mobileLiveState.listScrollTop > 10,
      `Expected .event-log-list to scroll internally to off-screen event, got scrollTop=${mobileLiveState.listScrollTop}`
    );
    assert.equal(mobileLiveState.activeVisible, true, 'Active Live event row must be scrolled into view inside container');
    assert.equal(mobileLiveState.windowScrollY, 0, `Mobile Live playback shifted window.scrollY to ${mobileLiveState.windowScrollY}`);

    await mPage.getByRole('tab', { name: 'Util' }).click();
    await mPage.waitForTimeout(300);
    await mPage.evaluate(() => window.scrollTo(0, 420));
    await mPage.waitForTimeout(250);
    await mPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'v5_390x844_util.png') });
    await ctxMob.close();

    // =========================================================================
    // 2B. Local GRID Bridge HTTP Guardrails & Cold Aggregate Body Validation
    // =========================================================================
    if (hasLocalCatalog) {
      const resUnknownMatch = await fetch(new URL('/api/grid/match?seriesId=999999999&gameNumber=1', LIVE_URL));
      assert.equal(resUnknownMatch.status, 404, `Expected 404 for unknown series, got ${resUnknownMatch.status}`);

      const resMalformedAgg = await fetch(new URL('/api/grid/aggregate?items=2775984:1,bad-item', LIVE_URL));
      assert.equal(resMalformedAgg.status, 400, `Expected 400 for malformed aggregate item, got ${resMalformedAgg.status}`);

      const resTrailingCommaAgg = await fetch(new URL('/api/grid/aggregate?items=2775984:1,', LIVE_URL));
      assert.equal(resTrailingCommaAgg.status, 400, `Expected 400 for trailing comma aggregate token, got ${resTrailingCommaAgg.status}`);

      const resEmptyTokenAgg = await fetch(new URL('/api/grid/aggregate?items=2775984:1,,2843066:1', LIVE_URL));
      assert.equal(resEmptyTokenAgg.status, 400, `Expected 400 for interior empty aggregate token, got ${resEmptyTokenAgg.status}`);

      const resTooManyAgg = await fetch(new URL('/api/grid/aggregate?items=2775984:1,2843066:1,2972883:1,1:1,2:1,3:1,4:1', LIVE_URL));
      assert.equal(resTooManyAgg.status, 400, `Expected 400 when exceeding 6 aggregate items, got ${resTooManyAgg.status}`);

      const resMissingAgg = await fetch(new URL('/api/grid/aggregate?items=2775984:1,999999999:1', LIVE_URL));
      assert.equal(resMissingAgg.status, 404, `Expected 404 when any aggregate game is missing, got ${resMissingAgg.status}`);

      const aggPromise = fetch(new URL('/api/grid/aggregate?items=2843062:3,2819704:2', LIVE_URL));
      await new Promise((r) => setTimeout(r, 15));
      const catStart = Date.now();
      const catConcurrentRes = await fetch(new URL('/api/grid/catalog', LIVE_URL));
      const catElapsedMs = Date.now() - catStart;
      assert.equal(catConcurrentRes.status, 200, 'Concurrent /api/grid/catalog must succeed during aggregate');
      assert.ok(catElapsedMs < 250, `Concurrent /api/grid/catalog must stay non-blocking (<250ms), took ${catElapsedMs}ms`);
      const aggConcRes = await aggPromise;
      assert.equal(aggConcRes.status, 200, `Expected 200 from Lotus aggregate, got ${aggConcRes.status}`);
      const aggJson = await aggConcRes.json();
      assert.ok(
        aggJson &&
          Array.isArray(aggJson.rounds) &&
          aggJson.rounds.length > 0 &&
          aggJson.sampleRateHzMin <= aggJson.sampleRateHz,
        'Aggregate response body must include valid merged rounds and bounded Hz metadata'
      );
    }

    // =========================================================================
    // 2C. Fresh-Context Late-Map Upload + Provenance + Mask Failure/Timeout/Cancel
    // =========================================================================
    // Context 1: Late-map Game-2 upload (provenance = UPLOADED GRID-FORMAT, NOT REAL GRID)
    const ctxUpload = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const uPage = await ctxUpload.newPage();
    uPage.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(`[upload] ${m.text()}`);
    });
    uPage.on('pageerror', (e) => pageErrors.push(`[upload] ${String(e)}`));

    await uPage.goto(LIVE_URL, { waitUntil: 'networkidle' });
    await uPage.waitForTimeout(500);
    await uPage.locator('.library-trigger-btn').click();
    await uPage.waitForTimeout(200);
    const fileInputs = uPage.locator('.upload-box input[type="file"]');
    await fileInputs.nth(0).setInputFiles({
      name: 'late_game2_test.jsonl',
      mimeType: 'application/json',
      buffer: Buffer.from(fixtures.lateMapLines, 'utf8'),
    });
    await fileInputs.nth(1).setInputFiles({
      name: 'late_game2_sup.jsonl',
      mimeType: 'application/json',
      buffer: Buffer.from(fixtures.lateSupLine, 'utf8'),
    });
    await uPage.locator('.upload-actions .modal-select').selectOption('2');
    await uPage.locator('.upload-submit-btn').click();
    await uPage.waitForTimeout(600);
    const uploadedHeader = await uPage.locator('.series-title').textContent();
    const uploadedBadge = await uPage.locator('.import-badge').textContent();
    const uploadedProvText = await uPage.locator('.uploaded-grid-pill').textContent();
    assert.ok(
      uploadedHeader?.includes('Haven') &&
        uploadedBadge?.includes('HAVEN') &&
        uploadedBadge?.includes('+3D SUP') &&
        uploadedProvText?.includes('UPLOADED GRID-FORMAT'),
      `Late-map Game-2 upload mismatch: title="${uploadedHeader}", badge="${uploadedBadge}", prov="${uploadedProvText}"`
    );
    await uPage.getByRole('tab', { name: 'Util' }).click();
    await uPage.waitForTimeout(200);
    assert.ok((await uPage.locator('.intel-card').count()) > 0, 'Late-map Game-2 Haven upload must populate Util Intel clusters');
    await ctxUpload.close();

    // Context 2: Fresh uncached Haven mask failure (aborted) -> asserts actual route hit + settles cleanly + distinct follow-up upload
    const ctxMaskFail = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const mfPage = await ctxMaskFail.newPage();
    attachErrorCollectors(mfPage, 'mask-fail', consoleErrors, pageErrors, true);
    let abortedHavenHits = 0;
    await mfPage.route('**/maps/haven.png', async (route) => {
      abortedHavenHits++;
      await route.abort();
    });
    await mfPage.goto(LIVE_URL, { waitUntil: 'networkidle' });
    await mfPage.waitForTimeout(350);
    const mfInput = mfPage.locator('.top-controls input[type="file"]');
    await mfInput.setInputFiles({
      name: 'fresh_abort_haven.jsonl',
      mimeType: 'application/json',
      buffer: Buffer.from(fixtures.singleHavenG1, 'utf8'),
    });
    await mfPage.waitForFunction(
      () => {
        const b = document.querySelector('.import-badge')?.textContent || '';
        return b.includes('HAVEN') && !b.includes('Decoding');
      },
      null,
      { timeout: 4000 }
    );
    assert.ok(abortedHavenHits >= 1, `Expected fresh aborted /maps/haven.png fetch, got hits=${abortedHavenHits}`);

    // Follow-up distinct Ascent upload immediately succeeds on same input (sync value cleared)
    await mfInput.setInputFiles({
      name: 'distinct_nrg.jsonl',
      mimeType: 'application/json',
      buffer: Buffer.from(fixtures.distinctAscentG1, 'utf8'),
    });
    await mfPage.waitForFunction(
      () => (document.querySelector('.series-title')?.textContent || '').includes('NRG Esports'),
      null,
      { timeout: 4000 }
    );
    await ctxMaskFail.close();

    // Context 3: Never-settling Haven image load (3s deadline) AND real pending cancel + subsequent distinct upload
    const ctxMaskTimeout = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const mtPage = await ctxMaskTimeout.newPage();
    attachErrorCollectors(mtPage, 'mask-timeout', consoleErrors, pageErrors, true);
    let releasePendingMask;
    let pendingMode = 'hang'; // first hang forever, then gated cancel
    await mtPage.route('**/maps/haven.png', async (route) => {
      if (pendingMode === 'hang') {
        // Never fulfills — tests 3s deadline settlement without hanging worker!
        return;
      }
      await new Promise((r) => {
        releasePendingMask = r;
      });
      await route.abort();
    });
    await mtPage.goto(LIVE_URL, { waitUntil: 'networkidle' });
    await mtPage.waitForTimeout(350);
    const mtInput = mtPage.locator('.top-controls input[type="file"]');

    // Part A: Never-settling mask resolves via internal timeout deadline and finishes upload cleanly
    await mtInput.setInputFiles({
      name: 'never_settle_haven.jsonl',
      mimeType: 'application/json',
      buffer: Buffer.from(fixtures.singleHavenG1, 'utf8'),
    });
    await mtPage.waitForFunction(
      () => {
        const b = document.querySelector('.import-badge')?.textContent || '';
        return b.includes('HAVEN') && !b.includes('Decoding');
      },
      null,
      { timeout: 6000 }
    );

    // Part B: Cancel WHILE genuinely pending on Decoding (in a second uncached Haven context using gated route)
    await ctxMaskTimeout.close();

    const ctxPendingCancel = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const pcPage = await ctxPendingCancel.newPage();
    attachErrorCollectors(pcPage, 'pending-cancel', consoleErrors, pageErrors, true);
    let pcGateResolved = false;
    let releasePcMask;
    let markPcMaskEntered;
    const pcMaskEnteredPromise = new Promise((res) => {
      markPcMaskEntered = res;
    });
    await pcPage.route('**/maps/haven.png', async (route) => {
      markPcMaskEntered?.();
      if (!pcGateResolved) {
        await new Promise((r) => {
          releasePcMask = r;
        });
      }
      await route.abort();
    });
    await pcPage.goto(LIVE_URL, { waitUntil: 'networkidle' });
    await pcPage.waitForTimeout(350);
    const pcInput = pcPage.locator('.top-controls input[type="file"]');
    await pcInput.setInputFiles({
      name: 'pending_cancel_haven.jsonl',
      mimeType: 'application/json',
      buffer: Buffer.from(fixtures.singleHavenG1, 'utf8'),
    });
    // Assert upload is genuinely in-flight on "Decoding" AND /maps/haven.png route entered before cancelling via Ascent
    await pcPage.waitForFunction(
      () => (document.querySelector('.import-badge')?.textContent || '').includes('Decoding'),
      null,
      { timeout: 3000 }
    );
    await pcMaskEnteredPromise;
    await pcPage.getByRole('button', { name: 'Ascent' }).click();
    pcGateResolved = true;
    releasePcMask?.();
    await pcPage.waitForTimeout(250);
    const titleAfterCancel = await pcPage.locator('.series-title').textContent();
    assert.ok(!titleAfterCancel?.includes('Sentinels'), `Cancelled Haven upload still overwrote active view: "${titleAfterCancel}"`);

    // Distinct follow-up upload succeeds immediately after pending cancellation!
    await pcInput.setInputFiles({
      name: 'post_cancel_nrg.jsonl',
      mimeType: 'application/json',
      buffer: Buffer.from(fixtures.distinctAscentG1, 'utf8'),
    });
    await pcPage.waitForFunction(
      () => (document.querySelector('.series-title')?.textContent || '').includes('NRG Esports'),
      null,
      { timeout: 4000 }
    );
    await ctxPendingCancel.close();

    // =========================================================================
    // 3. GitHub Pages Static Subpath Simulation (/strata9-valorant/)
    // =========================================================================
    const distDir = path.resolve(process.cwd(), 'dist');
    const mime = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.png': 'image/png',
      '.json': 'application/json',
      '.svg': 'image/svg+xml',
    };
    const ctxStatic = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const sPage = await ctxStatic.newPage();
    const gridApiRequests = [];
    const staticAssetUrls = [];
    sPage.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(`[static] ${m.text()}`);
    });
    sPage.on('pageerror', (e) => pageErrors.push(`[static] ${String(e)}`));

    await sPage.route('**/*', async (route) => {
      const u = route.request().url();
      if (u.includes('/api/grid/')) {
        gridApiRequests.push(u);
        await route.fulfill({ status: 404, body: 'Not Found' });
        return;
      }
      const prefix = 'https://summerlin008-coder.github.io/strata9-valorant/';
      if (u.startsWith(prefix)) {
        let rel = u.slice(prefix.length).split('?')[0];
        if (!rel) rel = 'index.html';
        const filePath = path.join(distDir, rel);
        if (filePath.startsWith(distDir) && fs.existsSync(filePath) && !fs.statSync(filePath).isDirectory()) {
          if (rel.startsWith('assets/')) staticAssetUrls.push(rel);
          await route.fulfill({
            status: 200,
            contentType: mime[path.extname(filePath)] || 'application/octet-stream',
            body: fs.readFileSync(filePath),
          });
          return;
        }
        await route.fulfill({ status: 404, body: 'Not Found' });
        return;
      }
      await route.abort();
    });

    await sPage.goto('https://summerlin008-coder.github.io/strata9-valorant/', {
      waitUntil: 'networkidle',
    });
    await sPage.waitForTimeout(800);

    assert.equal(
      gridApiRequests.length,
      0,
      `Static GitHub Pages host must make ZERO /api/grid/* requests, saw: ${gridApiRequests.join(', ')}`
    );
    assert.equal(await sPage.locator('.demo-preview-pill').count(), 1, 'Static GitHub Pages build must display DEMO PREVIEW provenance badge');
    await sPage.getByRole('button', { name: 'Haven' }).click();
    await sPage.waitForTimeout(300);
    const havenTitle = await sPage.locator('.series-title').textContent();
    const havenBtnText = await sPage.locator('.map-btn.active').textContent();
    assert.ok(havenTitle?.includes('Sentinel Protocol') && havenBtnText?.trim() === 'Haven', `Static demo Haven switch failed: got "${havenTitle}"`);

    await sPage.getByRole('tab', { name: 'Util' }).click();
    await sPage.waitForTimeout(250);
    assert.ok((await sPage.locator('.intel-card').count()) > 0, 'Static demo Util tab must populate placeable clusters');
    await sPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'v5_1280x720_static_pages.png') });

    // Worker static subpath test on /strata9-valorant/: upload .jsonl through UI and verify bundled worker loads & parses cleanly
    await sPage.locator('.top-controls input[type="file"]').setInputFiles({
      name: 'subpath_worker_check.jsonl',
      mimeType: 'application/json',
      buffer: Buffer.from(fixtures.singleHavenG1, 'utf8'),
    });
    await sPage.waitForFunction(
      () => (document.querySelector('.series-title')?.textContent || '').includes('Sentinels'),
      null,
      { timeout: 5000 }
    );
    assert.ok(
      staticAssetUrls.some((rel) => /^assets\/gridParse\.worker-[^/]+\.js$/.test(rel)),
      `Expected /strata9-valorant/ subpath static JS Worker bundle request (^assets/gridParse.worker-*.js), saw: ${JSON.stringify(staticAssetUrls)}`
    );
    assert.equal(
      gridApiRequests.length,
      0,
      `Static GitHub Pages host must make ZERO /api/grid/* requests even after upload, saw: ${gridApiRequests.join(', ')}`
    );
    await ctxStatic.close();

    // =========================================================================
    // 4. Live Rendered Playwright Twin-History Test (C9 POV invariance + Late-Seen Smoke vs ALL control)
    // =========================================================================
    const makeTwinFeed = (variant) => {
      const makePlayers = (oppWeapon, oppPos) => [
        { id: '101', name: 'OXY', character: { id: 'jett' }, alive: true, position: { x: 2000, y: -5000 }, currentHealth: 100, inventory: { items: [{ id: 'vandal', equipped: true }] } },
        { id: '201', name: 'zekken', character: { id: 'raze' }, alive: true, position: oppPos, currentHealth: 100, inventory: { items: [{ id: oppWeapon, equipped: true }] } },
      ];
      const baseTeams = (oppWeapon, oppPos, scoreOpp = 0) => [
        { id: '79', name: 'Cloud9', side: 'defender', score: 0, players: [makePlayers(oppWeapon, oppPos)[0]] },
        { id: '1079', name: 'Sentinels', side: 'attacker', score: scoreOpp, players: [makePlayers(oppWeapon, oppPos)[1]] },
      ];
      const oppWeapon = variant === 'A' ? 'operator' : 'vandal';
      const oppPos1 = variant === 'A' ? { x: -3600, y: 3600 } : { x: -3200, y: 3100 };
      const lines = [
        JSON.stringify({ occurredAt: '2025-05-01T10:00:00.000Z', seriesId: '501', events: [{ id: 't1', type: 'game-started-round', seriesState: { games: [{ id: 'g-twin', sequenceNumber: 1, map: { name: 'ascent' }, segments: [{ sequenceNumber: 1 }], teams: baseTeams(oppWeapon, oppPos1) }] } }] }),
        JSON.stringify({ occurredAt: '2025-05-01T10:00:10.000Z', seriesId: '501', events: [{ id: 't2', type: 'round-ended-freezetime', seriesState: { games: [{ id: 'g-twin', sequenceNumber: 1, map: { name: 'ascent' }, segments: [{ sequenceNumber: 1 }], teams: baseTeams(oppWeapon, oppPos1) }] } }] }),
        JSON.stringify({ occurredAt: '2025-05-01T10:00:12.000Z', seriesId: '501', events: [{ id: 't2-smk', type: 'player-used-ability', actor: { id: '201', state: { name: 'zekken', teamId: '1079', game: { position: oppPos1 } } }, target: { id: 'dark-cover' }, seriesState: { games: [{ id: 'g-twin', sequenceNumber: 1, map: { name: 'ascent' }, segments: [{ sequenceNumber: 1 }], teams: baseTeams(oppWeapon, oppPos1) }] } }] }),
        JSON.stringify({ occurredAt: '2025-05-01T10:00:14.000Z', seriesId: '501', events: [{ id: 't3', type: 'game-set-gameClock', seriesState: { games: [{ id: 'g-twin', sequenceNumber: 1, map: { name: 'ascent' }, segments: [{ sequenceNumber: 1 }], teams: baseTeams(oppWeapon, oppPos1) }] } }] }),
        JSON.stringify({ occurredAt: '2025-05-01T10:00:18.000Z', seriesId: '501', events: [{ id: 't4', type: 'player-completed-plantBomb', actor: { id: '201', state: { name: 'zekken', teamId: '1079', game: { position: oppPos1 } } }, seriesState: { games: [{ id: 'g-twin', sequenceNumber: 1, map: { name: 'ascent' }, segments: [{ sequenceNumber: 1 }], teams: baseTeams(oppWeapon, oppPos1) }] } }] }),
      ];
      if (variant === 'A') {
        lines.push(
          JSON.stringify({ occurredAt: '2025-05-01T10:00:19.000Z', seriesId: '501', events: [{ id: 't5a', type: 'player-used-ability', actor: { id: '201', state: { name: 'zekken', teamId: '1079', game: { position: oppPos1 } } }, target: { id: 'paint-shells' }, seriesState: { games: [{ id: 'g-twin', sequenceNumber: 1, map: { name: 'ascent' }, segments: [{ sequenceNumber: 1 }], teams: baseTeams(oppWeapon, oppPos1) }] } }] }),
          JSON.stringify({ occurredAt: '2025-05-01T10:00:19.500Z', seriesId: '501', events: [{ id: 't6a', type: 'player-completed-captureUltimateOrb', actor: { id: '201', state: { name: 'zekken', teamId: '1079', game: { position: oppPos1 } } }, seriesState: { games: [{ id: 'g-twin', sequenceNumber: 1, map: { name: 'ascent' }, segments: [{ sequenceNumber: 1 }], teams: baseTeams(oppWeapon, oppPos1) }] } }] }),
          // Later open-site smoke that only variant A casts behind wall vs observable later defuse timestamp shift
          JSON.stringify({ occurredAt: '2025-05-01T10:00:50.000Z', seriesId: '501', events: [{ id: 't7a', type: 'team-won-round', actor: { id: '1079' }, seriesState: { games: [{ id: 'g-twin', finished: true, map: { name: 'ascent' }, segments: [{ sequenceNumber: 1 }], teams: baseTeams(oppWeapon, oppPos1, 1) }] } }] })
        );
      } else {
        lines.push(
          JSON.stringify({ occurredAt: '2025-05-01T10:00:35.000Z', seriesId: '501', events: [{ id: 't7b', type: 'team-won-round', actor: { id: '1079' }, seriesState: { games: [{ id: 'g-twin', finished: true, map: { name: 'ascent' }, segments: [{ sequenceNumber: 1 }], teams: baseTeams(oppWeapon, oppPos1, 1) }] } }] })
        );
      }
      return lines.join('\n');
    };

    const runTwinSnapshot = async (variant) => {
      const ctxTwin = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      const tPage = await ctxTwin.newPage();
      attachErrorCollectors(tPage, `twin-${variant}`, consoleErrors, pageErrors, true);
      await tPage.goto(LIVE_URL, { waitUntil: 'networkidle' });
      await tPage.waitForTimeout(250);
      await tPage.locator('.top-controls input[type="file"]').setInputFiles({
        name: `twin_${variant}.jsonl`,
        mimeType: 'application/json',
        buffer: Buffer.from(makeTwinFeed(variant), 'utf8'),
      });
      await tPage.waitForFunction(
        () => {
          const b = document.querySelector('.import-badge')?.textContent || '';
          const t = document.querySelector('.series-title')?.textContent || '';
          return t.includes('Sentinels') && !b.includes('Decoding');
        },
        null,
        { timeout: 5000 }
      );
      // Wait for ascent.png walkability mask + switch to C9 POV + pause + click 10% (exact t = 10.0s!)
      await tPage.waitForTimeout(250);
      await tPage.locator('.pov-btn', { hasText: 'C9 POV' }).click();
      await tPage.waitForTimeout(100);
      const isPlayingBtn = (await tPage.locator('.play-btn').textContent())?.trim();
      if (isPlayingBtn?.includes('❚❚')) {
        await tPage.locator('.play-btn').click();
      }
      const trk = await tPage.locator('.timeline-track').boundingBox();
      assert.ok(trk, 'Twin test track box missing');
      await tPage.mouse.click(trk.x + trk.width * 0.1, trk.y + trk.height / 2);
      await tPage.waitForTimeout(220);

      const snapDomAndCanvas = async () =>
        await tPage.evaluate(() => {
          const domText =
            (document.querySelector('.replay-column')?.innerText || '') +
            '||' +
            (document.querySelector('.hud-rail')?.innerText || '');
          const track = document.querySelector('[role="slider"]');
          const aria = track
            ? `${track.getAttribute('aria-valuemax')}|${track.getAttribute('aria-valuetext')}`
            : '';
          const mc = document.querySelector('.tactical-canvas');
          const canvasUrl = mc && 'toDataURL' in mc ? mc.toDataURL('image/png') : '';
          return { domText: `${domText}@@${aria}`, canvasUrl };
        });

      const fogSnap = await snapDomAndCanvas();
      assert.ok(fogSnap.canvasUrl.startsWith('data:image/png;base64,') && fogSnap.canvasUrl.length > 2000, 'Expected non-empty rendered .tactical-canvas PNG in Fog POV');
      await tPage.locator('.pov-btn', { hasText: 'ALL' }).click();
      await tPage.waitForTimeout(180);
      const allSnap = await snapDomAndCanvas();
      assert.ok(allSnap.canvasUrl.startsWith('data:image/png;base64,') && allSnap.canvasUrl.length > 2000, 'Expected non-empty rendered .tactical-canvas PNG in ALL POV');
      await ctxTwin.close();
      return {
        fogDomHash: crypto.createHash('sha256').update(fogSnap.domText).digest('hex'),
        fogCanvasHash: crypto.createHash('sha256').update(fogSnap.canvasUrl).digest('hex'),
        fogDomRaw: fogSnap.domText,
        allDomHash: crypto.createHash('sha256').update(allSnap.domText).digest('hex'),
        allCanvasHash: crypto.createHash('sha256').update(allSnap.canvasUrl).digest('hex'),
      };
    };

    const twinResA = await runTwinSnapshot('A');
    const twinResB = await runTwinSnapshot('B');
    assert.equal(
      twinResA.fogDomHash,
      twinResB.fogDomHash,
      `Live Twin-History C9-POV DOM leaked behind-wall future difference!\nA:\n${twinResA.fogDomRaw}\n---\nB:\n${twinResB.fogDomRaw}`
    );
    assert.equal(
      twinResA.fogCanvasHash,
      twinResB.fogCanvasHash,
      'Live Twin-History C9-POV rendered map canvas pixels differed despite identical observable POV history!'
    );
    assert.notEqual(
      twinResA.allDomHash,
      twinResB.allDomHash,
      'Positive control failed: ALL-POV DOM must reflect behind-wall differences!'
    );
    assert.notEqual(
      twinResA.allCanvasHash,
      twinResB.allCanvasHash,
      'Positive control failed: ALL-POV rendered map pixels must reflect behind-wall differences!'
    );

    // Late-Seen Smoke Onset Blinding + obsT Pin/Log Invariance (smoke cast at 2.0s vs 3.5s behind wall, spotted by C9 only at 8.0s)
    const makeLateSmokeTwinFeed = (variant) => {
      const mkTeams = (oxyPos, zekPos, scoreOpp = 0) => [
        {
          id: '79',
          name: 'Cloud9',
          side: 'defender',
          score: 0,
          players: [{ id: '101', name: 'OXY', character: { id: 'jett' }, alive: true, position: oxyPos, currentHealth: 100, inventory: { items: [{ id: 'vandal', equipped: true }] } }],
        },
        {
          id: '1079',
          name: 'Sentinels',
          side: 'attacker',
          score: scoreOpp,
          players: [{ id: '201', name: 'zekken', character: { id: 'omen' }, alive: true, position: zekPos, currentHealth: 100, inventory: { items: [{ id: 'vandal', equipped: true }] } }],
        },
      ];
      const oxyFar = { x: 2000, y: -5000 };
      const smokeOrigin = { x: -3600, y: 3600 };
      const oxyNearSmoke = { x: -3500, y: 3500 };
      const zekFar = { x: 4000, y: 4000 };
      const castIso = variant === 'A' ? '2025-05-01T10:00:12.000Z' : '2025-05-01T10:00:13.500Z';
      return [
        JSON.stringify({ occurredAt: '2025-05-01T10:00:00.000Z', seriesId: '502', events: [{ id: 'ls1', type: 'game-started-round', seriesState: { games: [{ id: 'g-late-smk', sequenceNumber: 1, map: { name: 'ascent' }, segments: [{ sequenceNumber: 1 }], teams: mkTeams(oxyFar, smokeOrigin) }] } }] }),
        JSON.stringify({ occurredAt: '2025-05-01T10:00:10.000Z', seriesId: '502', events: [{ id: 'ls2', type: 'round-ended-freezetime', seriesState: { games: [{ id: 'g-late-smk', sequenceNumber: 1, map: { name: 'ascent' }, segments: [{ sequenceNumber: 1 }], teams: mkTeams(oxyFar, smokeOrigin) }] } }] }),
        JSON.stringify({ occurredAt: castIso, seriesId: '502', events: [{ id: 'ls-smk', type: 'player-used-ability', actor: { id: '201', state: { name: 'zekken', teamId: '1079', game: { position: smokeOrigin } } }, target: { id: 'dark-cover' }, seriesState: { games: [{ id: 'g-late-smk', sequenceNumber: 1, map: { name: 'ascent' }, segments: [{ sequenceNumber: 1 }], teams: mkTeams(oxyFar, smokeOrigin) }] } }] }),
        JSON.stringify({ occurredAt: '2025-05-01T10:00:17.500Z', seriesId: '502', events: [{ id: 'ls3', type: 'game-set-gameClock', seriesState: { games: [{ id: 'g-late-smk', sequenceNumber: 1, map: { name: 'ascent' }, segments: [{ sequenceNumber: 1 }], teams: mkTeams(oxyFar, zekFar) }] } }] }),
        JSON.stringify({ occurredAt: '2025-05-01T10:00:18.000Z', seriesId: '502', events: [{ id: 'ls4', type: 'game-set-gameClock', seriesState: { games: [{ id: 'g-late-smk', sequenceNumber: 1, map: { name: 'ascent' }, segments: [{ sequenceNumber: 1 }], teams: mkTeams(oxyNearSmoke, zekFar) }] } }] }),
        JSON.stringify({ occurredAt: '2025-05-01T10:00:35.000Z', seriesId: '502', events: [{ id: 'ls5', type: 'team-won-round', actor: { id: '1079' }, seriesState: { games: [{ id: 'g-late-smk', finished: true, map: { name: 'ascent' }, segments: [{ sequenceNumber: 1 }], teams: mkTeams(oxyNearSmoke, zekFar, 1) }] } }] }),
      ].join('\n');
    };

    const runLateSmokeTwin = async (variant) => {
      const ctxTwin = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      const tPage = await ctxTwin.newPage();
      attachErrorCollectors(tPage, `late-smk-${variant}`, consoleErrors, pageErrors, true);
      await tPage.goto(LIVE_URL, { waitUntil: 'networkidle' });
      await tPage.waitForTimeout(250);
      await tPage.locator('.top-controls input[type="file"]').setInputFiles({
        name: `late_smk_${variant}.jsonl`,
        mimeType: 'application/json',
        buffer: Buffer.from(makeLateSmokeTwinFeed(variant), 'utf8'),
      });
      await tPage.waitForFunction(
        () => {
          const b = document.querySelector('.import-badge')?.textContent || '';
          const t = document.querySelector('.series-title')?.textContent || '';
          return t.includes('Sentinels') && !b.includes('Decoding');
        },
        null,
        { timeout: 5000 }
      );
      await tPage.waitForTimeout(250);
      await tPage.locator('.pov-btn', { hasText: 'C9 POV' }).click();
      await tPage.waitForTimeout(100);
      const isPlayingBtn = (await tPage.locator('.play-btn').textContent())?.trim();
      if (isPlayingBtn?.includes('❚❚')) {
        await tPage.locator('.play-btn').click();
      }
      const trk = await tPage.locator('.timeline-track').boundingBox();
      assert.ok(trk, 'Late smoke twin track box missing');
      await tPage.mouse.click(trk.x + trk.width * 0.1, trk.y + trk.height / 2);
      await tPage.waitForTimeout(220);

      const snapDomAndCanvas = async () =>
        await tPage.evaluate(() => {
          const domText =
            (document.querySelector('.replay-column')?.innerText || '') +
            '||' +
            (document.querySelector('.hud-rail')?.innerText || '');
          const pinAria = Array.from(document.querySelectorAll('.timeline-pin'))
            .map((el) => `${el.getAttribute('aria-label') || ''}|${el.getAttribute('style') || ''}`)
            .join(';');
          const mc = document.querySelector('.tactical-canvas');
          const canvasUrl = mc && 'toDataURL' in mc ? mc.toDataURL('image/png') : '';
          return { domText: `${domText}@@${pinAria}`, canvasUrl };
        });

      const fogSnap = await snapDomAndCanvas();
      await tPage.locator('.pov-btn', { hasText: 'ALL' }).click();
      await tPage.waitForTimeout(180);
      const allSnap = await snapDomAndCanvas();
      await ctxTwin.close();
      return {
        fogDomHash: crypto.createHash('sha256').update(fogSnap.domText).digest('hex'),
        fogCanvasHash: crypto.createHash('sha256').update(fogSnap.canvasUrl).digest('hex'),
        fogDomRaw: fogSnap.domText,
        allDomHash: crypto.createHash('sha256').update(allSnap.domText).digest('hex'),
        allCanvasHash: crypto.createHash('sha256').update(allSnap.canvasUrl).digest('hex'),
      };
    };

    const lateSmkA = await runLateSmokeTwin('A');
    const lateSmkB = await runLateSmokeTwin('B');
    assert.equal(
      lateSmkA.fogDomHash,
      lateSmkB.fogDomHash,
      `Late-seen smoke onset time leaked into C9-POV DOM/pin!\nA:\n${lateSmkA.fogDomRaw}\n---\nB:\n${lateSmkB.fogDomRaw}`
    );
    assert.equal(
      lateSmkA.fogCanvasHash,
      lateSmkB.fogCanvasHash,
      'Late-seen smoke elapsed countdown/ring leaked into C9-POV rendered .tactical-canvas pixels!'
    );
    assert.notEqual(lateSmkA.allDomHash, lateSmkB.allDomHash, 'ALL-POV positive control failed for late smoke twin');
    assert.notEqual(lateSmkA.allCanvasHash, lateSmkB.allCanvasHash, 'ALL-POV canvas positive control failed for late smoke twin');

    // Simultaneous-First-Observation Multi-Ability Twin Test (2 smokes + flash + recon cast at staggered blind times,
    // all first exposed simultaneously at t=8.0s -> C9 POV DOM, pins, log, & canvas pixels MUST be byte-identical!)
    const makeSimMultiTwinFeed = (variant) => {
      const mkTeams = (oxyPos, zekPos, scoreOpp = 0) => [
        {
          id: '79',
          name: 'Cloud9',
          side: 'defender',
          score: 0,
          players: [{ id: '101', name: 'OXY', character: { id: 'jett' }, alive: true, position: oxyPos, currentHealth: 100, inventory: { items: [{ id: 'vandal', equipped: true }] } }],
        },
        {
          id: '1079',
          name: 'Sentinels',
          side: 'attacker',
          score: scoreOpp,
          players: [{ id: '201', name: 'zekken', character: { id: 'omen' }, alive: true, position: zekPos, currentHealth: 100, inventory: { items: [{ id: 'vandal', equipped: true }] } }],
        },
      ];
      const oxyFar = { x: 2000, y: -5000 };
      const siteOrigin = { x: -3600, y: 3600 };
      const oxyNearSite = { x: -3500, y: 3500 };
      const zekFar = { x: 4000, y: 4000 };
      const smk1Iso = variant === 'A' ? '2025-05-01T10:00:12.000Z' : '2025-05-01T10:00:13.500Z';
      const smk2Iso = variant === 'A' ? '2025-05-01T10:00:14.100Z' : '2025-05-01T10:00:15.200Z';
      const reconIso = variant === 'A' ? '2025-05-01T10:00:16.200Z' : '2025-05-01T10:00:17.100Z';
      const flashIso = variant === 'A' ? '2025-05-01T10:00:17.400Z' : '2025-05-01T10:00:17.750Z';
      return [
        JSON.stringify({ occurredAt: '2025-05-01T10:00:00.000Z', seriesId: '503', events: [{ id: 'sm1', type: 'game-started-round', seriesState: { games: [{ id: 'g-sim-multi', sequenceNumber: 1, map: { name: 'ascent' }, segments: [{ sequenceNumber: 1 }], teams: mkTeams(oxyFar, siteOrigin) }] } }] }),
        JSON.stringify({ occurredAt: '2025-05-01T10:00:10.000Z', seriesId: '503', events: [{ id: 'sm2', type: 'round-ended-freezetime', seriesState: { games: [{ id: 'g-sim-multi', sequenceNumber: 1, map: { name: 'ascent' }, segments: [{ sequenceNumber: 1 }], teams: mkTeams(oxyFar, siteOrigin) }] } }] }),
        JSON.stringify({ occurredAt: smk1Iso, seriesId: '503', events: [{ id: 'sm-ab1', type: 'player-used-ability', actor: { id: '201', state: { name: 'zekken', teamId: '1079', game: { position: siteOrigin } } }, target: { id: 'dark-cover' }, seriesState: { games: [{ id: 'g-sim-multi', sequenceNumber: 1, map: { name: 'ascent' }, segments: [{ sequenceNumber: 1 }], teams: mkTeams(oxyFar, siteOrigin) }] } }] }),
        JSON.stringify({ occurredAt: smk2Iso, seriesId: '503', events: [{ id: 'sm-ab2', type: 'player-used-ability', actor: { id: '201', state: { name: 'zekken', teamId: '1079', game: { position: { x: -3450, y: 3650 } } } }, target: { id: 'dark-cover' }, seriesState: { games: [{ id: 'g-sim-multi', sequenceNumber: 1, map: { name: 'ascent' }, segments: [{ sequenceNumber: 1 }], teams: mkTeams(oxyFar, { x: -3450, y: 3650 }) }] } }] }),
        JSON.stringify({ occurredAt: reconIso, seriesId: '503', events: [{ id: 'sm-rec', type: 'player-used-ability', actor: { id: '201', state: { name: 'zekken', teamId: '1079', game: { position: siteOrigin } } }, target: { id: 'recon-bolt' }, seriesState: { games: [{ id: 'g-sim-multi', sequenceNumber: 1, map: { name: 'ascent' }, segments: [{ sequenceNumber: 1 }], teams: mkTeams(oxyFar, siteOrigin) }] } }] }),
        JSON.stringify({ occurredAt: flashIso, seriesId: '503', events: [{ id: 'sm-fl', type: 'player-used-ability', actor: { id: '201', state: { name: 'zekken', teamId: '1079', game: { position: siteOrigin } } }, target: { id: 'paranoia' }, seriesState: { games: [{ id: 'g-sim-multi', sequenceNumber: 1, map: { name: 'ascent' }, segments: [{ sequenceNumber: 1 }], teams: mkTeams(oxyFar, siteOrigin) }] } }] }),
        JSON.stringify({ occurredAt: '2025-05-01T10:00:17.850Z', seriesId: '503', events: [{ id: 'sm3', type: 'game-set-gameClock', seriesState: { games: [{ id: 'g-sim-multi', sequenceNumber: 1, map: { name: 'ascent' }, segments: [{ sequenceNumber: 1 }], teams: mkTeams(oxyFar, zekFar) }] } }] }),
        JSON.stringify({ occurredAt: '2025-05-01T10:00:18.000Z', seriesId: '503', events: [{ id: 'sm4', type: 'game-set-gameClock', seriesState: { games: [{ id: 'g-sim-multi', sequenceNumber: 1, map: { name: 'ascent' }, segments: [{ sequenceNumber: 1 }], teams: mkTeams(oxyNearSite, zekFar) }] } }] }),
        JSON.stringify({ occurredAt: '2025-05-01T10:00:35.000Z', seriesId: '503', events: [{ id: 'sm5', type: 'team-won-round', actor: { id: '1079' }, seriesState: { games: [{ id: 'g-sim-multi', finished: true, map: { name: 'ascent' }, segments: [{ sequenceNumber: 1 }], teams: mkTeams(oxyNearSite, zekFar, 1) }] } }] }),
      ].join('\n');
    };

    const runSimMultiTwin = async (variant) => {
      const ctxTwin = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      const tPage = await ctxTwin.newPage();
      attachErrorCollectors(tPage, `sim-multi-${variant}`, consoleErrors, pageErrors, true);
      await tPage.goto(LIVE_URL, { waitUntil: 'networkidle' });
      await tPage.waitForTimeout(250);
      await tPage.locator('.top-controls input[type="file"]').setInputFiles({
        name: `sim_multi_${variant}.jsonl`,
        mimeType: 'application/json',
        buffer: Buffer.from(makeSimMultiTwinFeed(variant), 'utf8'),
      });
      await tPage.waitForFunction(
        () => {
          const b = document.querySelector('.import-badge')?.textContent || '';
          const t = document.querySelector('.series-title')?.textContent || '';
          return t.includes('Sentinels') && !b.includes('Decoding');
        },
        null,
        { timeout: 5000 }
      );
      await tPage.waitForTimeout(250);
      await tPage.locator('.pov-btn', { hasText: 'C9 POV' }).click();
      await tPage.waitForTimeout(100);
      const isPlayingBtn = (await tPage.locator('.play-btn').textContent())?.trim();
      if (isPlayingBtn?.includes('❚❚')) {
        await tPage.locator('.play-btn').click();
      }
      const trk = await tPage.locator('.timeline-track').boundingBox();
      assert.ok(trk, 'Sim-multi twin track box missing');
      await tPage.mouse.click(trk.x + trk.width * 0.085, trk.y + trk.height / 2);
      await tPage.waitForTimeout(220);

      const snapDomAndCanvas = async () =>
        await tPage.evaluate(() => {
          const domText =
            (document.querySelector('.replay-column')?.innerText || '') +
            '||' +
            (document.querySelector('.hud-rail')?.innerText || '');
          const pinAria = Array.from(document.querySelectorAll('.timeline-pin'))
            .map((el) => `${el.getAttribute('aria-label') || ''}|${el.getAttribute('style') || ''}`)
            .join(';');
          const mc = document.querySelector('.tactical-canvas');
          const canvasUrl = mc && 'toDataURL' in mc ? mc.toDataURL('image/png') : '';
          return { domText: `${domText}@@${pinAria}`, canvasUrl };
        });

      const fogSnap = await snapDomAndCanvas();
      await tPage.locator('.pov-btn', { hasText: 'ALL' }).click();
      await tPage.waitForTimeout(180);
      const allSnap = await snapDomAndCanvas();
      await ctxTwin.close();
      return {
        fogDomHash: crypto.createHash('sha256').update(fogSnap.domText).digest('hex'),
        fogCanvasHash: crypto.createHash('sha256').update(fogSnap.canvasUrl).digest('hex'),
        fogDomRaw: fogSnap.domText,
        allDomHash: crypto.createHash('sha256').update(allSnap.domText).digest('hex'),
        allCanvasHash: crypto.createHash('sha256').update(allSnap.canvasUrl).digest('hex'),
      };
    };

    const simMultiA = await runSimMultiTwin('A');
    const simMultiB = await runSimMultiTwin('B');
    assert.equal(
      simMultiA.fogDomHash,
      simMultiB.fogDomHash,
      `Simultaneous first-observation multi-ability twin leaked into C9-POV DOM/log/pins!\nA:\n${simMultiA.fogDomRaw}\n---\nB:\n${simMultiB.fogDomRaw}`
    );
    assert.equal(
      simMultiA.fogCanvasHash,
      simMultiB.fogCanvasHash,
      'Simultaneous first-observation flash/recon/smoke timing leaked into C9-POV rendered .tactical-canvas pixels!'
    );
    assert.notEqual(simMultiA.allDomHash, simMultiB.allDomHash, 'ALL-POV DOM positive control failed for sim-multi twin');
    assert.notEqual(simMultiA.allCanvasHash, simMultiB.allCanvasHash, 'ALL-POV canvas positive control failed for sim-multi twin');

    // =========================================================================
    // 5. verify_truth.mjs Negative Detection Test on Temp Prohibited Dist File (cleaned in finally)
    // =========================================================================
    execFileSync('node', ['scripts/verify_truth.mjs', '--require-dist'], { stdio: 'pipe' });
    const tempLeakFile = path.join(distDir, '.env.leak');
    try {
      fs.writeFileSync(tempLeakFile, 'SECRET_LEAK=1\n', 'utf8');
      let leakRejected = false;
      try {
        execFileSync('node', ['scripts/verify_truth.mjs', '--require-dist'], { stdio: 'pipe' });
      } catch {
        leakRejected = true;
      }
      assert.equal(leakRejected, true, 'verify_truth.mjs must reject prohibited .env.leak file inside dist/');
    } finally {
      fs.rmSync(tempLeakFile, { force: true });
    }
    execFileSync('node', ['scripts/verify_truth.mjs', '--require-dist'], { stdio: 'pipe' });

    assert.equal(consoleErrors.length, 0, `Console errors detected:\n${consoleErrors.join('\n')}`);
    assert.equal(pageErrors.length, 0, `Page errors detected:\n${pageErrors.join('\n')}`);

    console.log(
      JSON.stringify(
        {
          status: 'PASS',
          hasLocalCatalog,
          desktop1280x720: deskMetrics,
          mobile390x844: mobMetrics,
          c9PovAudit,
          oppPovC9FogCount,
          abortedHavenHits,
          utilCountsAllWin,
          utilCountsEarly,
          consoleErrors: 0,
          pageErrors: 0,
        },
        null,
        2
      )
    );
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error('BROWSER REGRESSION FAILED:', err);
  process.exit(1);
});
