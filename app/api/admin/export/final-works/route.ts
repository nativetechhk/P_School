// POST /api/admin/export/final-works {classId} → 全班完成作 ZIP（§5.7），串流回應
// index.html 總目錄 + 每人資料夾（carousel.html 第 6 節輪播 + portfolio.pdf 作品集）
// 重用單一 Chrome 實例 + 串流 ZIP：避免逐個學生重啟 Chrome 及代理 60/100 秒逾時。
import { NextRequest } from 'next/server';
import { Readable } from 'node:stream';
import archiver from 'archiver';
import type { Browser } from 'puppeteer-core';
import { prisma } from '@/lib/db';
import { requireStaff, unauthorized } from '@/lib/session';
import { portfolioPdf, launchBrowser } from '@/lib/export';
import { storage } from '@/lib/storage';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 800;

function esc(s: string): string {
  return (s ?? '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]!));
}

export async function POST(req: NextRequest) {
  const staff = await requireStaff();
  if (!staff) return unauthorized();
  const body = await req.json().catch(() => ({}));
  const classId = String(body.classId ?? '');
  const cls = await prisma.class.findUnique({ where: { id: classId } });
  const students = await prisma.student.findMany({ where: { classId }, orderBy: { username: 'asc' } });
  if (!students.length) return new Response(JSON.stringify({ ok: false, error: '此班沒有學生' }), { status: 404, headers: { 'Content-Type': 'application/json' } });

  const archive = archiver('zip', { zlib: { level: 6 } });
  archive.on('error', (e) => console.error('[final-works] archive error', e));

  // 背景逐個學生產出，邊產邊串流（append 即時流出）
  (async () => {
    let browser: Browser | null = null;
    const entries: { who: string; folder: string; hasCarousel: boolean; hasPdf: boolean }[] = [];
    try {
      browser = await launchBrowser();
      for (const s of students) {
        const who = s.nickname || s.username;
        const folder = s.username;
        let hasCarousel = false, hasPdf = false;
        const carousel = await prisma.artifact.findFirst({
          where: { studentId: s.id, role: 'carousel', status: 'ok' }, orderBy: { createdAt: 'desc' },
        });
        if (carousel) {
          const html = await storage.read(carousel.filePath).catch(() => null);
          if (html) { archive.append(html, { name: `${folder}/carousel.html` }); hasCarousel = true; }
        }
        try {
          const pdf = await portfolioPdf(s.id, browser);
          archive.append(pdf, { name: `${folder}/portfolio.pdf` });
          hasPdf = true;
        } catch (e) {
          console.error(`[final-works] ${folder} portfolio failed`, (e as Error).message);
        }
        if (hasCarousel || hasPdf) entries.push({ who, folder, hasCarousel, hasPdf });
      }

      const links = entries.map((e) => `<li><b>${esc(e.who)}</b>（${esc(e.folder)}）：
        ${e.hasCarousel ? `<a href="./${esc(e.folder)}/carousel.html">🎠 輪播</a>` : ''}
        ${e.hasPdf ? `<a href="./${esc(e.folder)}/portfolio.pdf">📘 作品集 PDF</a>` : ''}</li>`).join('');
      const index = `<!doctype html><html lang="zh-HK"><head><meta charset="utf-8"><title>${esc(cls?.name ?? '')} 完成作</title>
        <style>body{font-family:"PingFang TC","Noto Sans TC",sans-serif;max-width:800px;margin:40px auto;padding:0 20px;}
        h1{color:#c2185b} li{font-size:20px;margin:12px 0;line-height:1.8} a{margin-right:14px}</style></head>
        <body><h1>🎨 ${esc(cls?.name ?? '')} — 全班完成作</h1><ol>${links}</ol></body></html>`;
      archive.append(Buffer.from(index, 'utf8'), { name: 'index.html' });
    } catch (e) {
      archive.append(Buffer.from(`完成作匯出發生錯誤：${String((e as Error).message)}`, 'utf8'), { name: 'ERROR.txt' });
    } finally {
      if (browser) await browser.close().catch(() => {});
      archive.finalize();
    }
  })();

  const webStream = Readable.toWeb(archive) as unknown as ReadableStream;
  return new Response(webStream, {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="final-works-${classId}.zip"`,
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}
