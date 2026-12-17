import { copyText } from './clipboard';

describe('複製純文字的後備流程', () => {
  it('Clipboard API 可用時直接使用，不呼叫舊式複製', async () => {
    const written: string[] = [];
    const legacy = vi.fn(() => true);
    expect(await copyText('報告', { writeText: async (t) => void written.push(t), legacyCopy: legacy })).toBe('copied');
    expect(written).toEqual(['報告']);
    expect(legacy).not.toHaveBeenCalled();
  });

  it('Clipboard API 被封鎖（例如內嵌 iframe）時改用舊式複製', async () => {
    const legacy = vi.fn(() => true);
    const blocked = async () => {
      throw new Error('NotAllowedError');
    };
    expect(await copyText('報告', { writeText: blocked, legacyCopy: legacy })).toBe('copied');
    expect(legacy).toHaveBeenCalledWith('報告');
  });

  it('沒有 Clipboard API 時改用舊式複製', async () => {
    expect(await copyText('報告', { writeText: null, legacyCopy: () => true })).toBe('copied');
  });

  it('兩種方式都失敗時回傳 manual，由介面列出全文讓使用者自行複製', async () => {
    const blocked = async () => {
      throw new Error('NotAllowedError');
    };
    expect(await copyText('報告', { writeText: blocked, legacyCopy: () => false })).toBe('manual');
    expect(await copyText('報告', { writeText: null, legacyCopy: () => false })).toBe('manual');
  });
});
