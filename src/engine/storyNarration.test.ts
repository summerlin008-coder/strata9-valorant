import { describe, expect, it } from 'vitest';
import { interpolatePlayers } from './gridParser';
import { BUILTIN_SERIES } from './sampleData';
import { buildLiveStoryLine } from './storyNarration';

describe('storyNarration — Plain-Language Play-by-Play Caption Engine', () => {
  it('narrates First Blood elimination and Fake Defuse in both EN and ZH', () => {
    const r1 = BUILTIN_SERIES.ascent.rounds[0];
    const fb = r1.kills.find((k) => k.firstBlood)!;
    const fbPlayers = interpolatePlayers(r1, fb.t + 0.5);
    const fbLine = buildLiveStoryLine(r1, fbPlayers, fb.t + 0.5, 'Cloud9', 'Vortex');
    expect(fbLine.mood).toBe('duel');
    expect(fbLine.badgeEn).toBe('FIRST BLOOD');
    expect(fbLine.textEn).toContain(fb.killer);
    expect(fbLine.textZh).toContain(fb.victim);

    const fake = (r1.defuseAttempts ?? []).find((d) => d.type === 'stop')!;
    const fakePlayers = interpolatePlayers(r1, fake.t + 0.5);
    const fakeLine = buildLiveStoryLine(r1, fakePlayers, fake.t + 0.5, 'Cloud9', 'Vortex');
    expect(fakeLine.mood).toBe('fake');
    expect(fakeLine.badgeZh).toBe('假拆骗枪');
  });

  it('narrates Operator watch on full-buy opening frames', () => {
    const r3 = BUILTIN_SERIES.ascent.rounds[2];
    const openPlayers = interpolatePlayers(r3, 2.0);
    const openLine = buildLiveStoryLine(r3, openPlayers, 2.0, 'Cloud9', 'Vortex');
    expect(openLine.mood).toBe('opening');
    expect(openLine.badgeEn).toBe('OP WATCH');
    expect(openLine.textEn).toContain('Operator');
  });

  it('narrates post-plant countdown cleanly when Spike is down', () => {
    const r3 = BUILTIN_SERIES.ascent.rounds[2];
    const plant = r3.spikeEvents.find((s) => s.type === 'planted')!;
    const postPlayers = interpolatePlayers(r3, plant.t + 4);
    const postLine = buildLiveStoryLine(r3, postPlayers, plant.t + 4, 'Cloud9', 'Vortex');
    expect(postLine.mood).toBe('plant');
    expect(postLine.badgeEn).toContain(`SITE ${plant.site}`);
  });
});
