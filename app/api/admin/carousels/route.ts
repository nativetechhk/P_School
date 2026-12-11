// GET /api/admin/carousels?classId= → 本班各學生第 6 節輪播（供投影「作品發表」模式）
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireStaff, unauthorized } from '@/lib/session';
import { signPath } from '@/lib/storage';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const staff = await requireStaff();
  if (!staff) return unauthorized();
  const classId = req.nextUrl.searchParams.get('classId');
  if (!classId) return NextResponse.json({ ok: false, error: '缺少 classId' }, { status: 400 });

  const students = await prisma.student.findMany({ where: { classId }, orderBy: { username: 'asc' } });
  const carousels = await prisma.artifact.findMany({
    where: { classId, role: 'carousel', status: 'ok' },
    orderBy: { createdAt: 'desc' },
  });
  // 每位學生取最新一個輪播
  const latestByStudent = new Map<string, (typeof carousels)[number]>();
  for (const c of carousels) if (!latestByStudent.has(c.studentId)) latestByStudent.set(c.studentId, c);

  const list = students.map((s) => {
    const c = latestByStudent.get(s.id);
    return {
      studentId: s.id,
      who: s.nickname || s.username,
      username: s.username,
      hasCarousel: !!c,
      url: c ? signPath(c.filePath, 7200) : null,
      createdAt: c?.createdAt ?? null,
    };
  });
  return NextResponse.json({ ok: true, students: list, total: list.length, withCarousel: list.filter((x) => x.hasCarousel).length });
}
