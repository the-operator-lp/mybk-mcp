'use strict';

const STUDENT_INFO = '/api/v1/student/get-student-info?null';
const SEMESTER_YEAR = '/api/v1/semester-year/short?null';
const EXAM_SCHEDULE = '/api/thoi-khoa-bieu/lich-thi-sinh-vien/v1';

function visit(value, fn, seen = new Set()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  fn(value);
  for (const child of Object.values(value)) visit(child, fn, seen);
}

function findField(value, names) {
  const wanted = new Set(names.map(name => name.toLowerCase()));
  let found;
  visit(value, object => {
    if (found !== undefined) return;
    for (const [key, field] of Object.entries(object)) {
      if (wanted.has(key.toLowerCase()) && field !== null && field !== undefined && field !== '') {
        found = field;
        break;
      }
    }
  });
  return found;
}

function getStudentCode(studentInfo) {
  const code = studentInfo?.data?.code ?? findField(studentInfo, ['masv', 'ma_sv', 'studentid', 'studentcode']);
  if (code === undefined || code === null || code === '') throw new Error('The student info response did not contain a student code.');
  return String(code);
}

function getCurrentSemester(payload) {
  let current;
  visit(payload, object => {
    if (current) return;
    if (object.isCurrent === true || object.current === true || object.is_current === true) current = object;
  });
  if (!current && payload?.data && !Array.isArray(payload.data) && typeof payload.data === 'object') current = payload.data;
  const year = current && findField(current, ['namhoc', 'academicYear', 'year']);
  const semester = current && findField(current, ['hocky', 'semester']);
  if (year === undefined || semester === undefined) {
    throw new Error('The semester response did not identify the current academic year and semester.');
  }
  return { year: String(year), semester: String(semester) };
}

function createTools(client, authProvider) {
  async function getExamSchedule(args = {}) {
    const studentInfo = await client.get(STUDENT_INFO);
    const masv = getStudentCode(studentInfo);
    let { namhoc, hocky } = args;
    if (!namhoc || !hocky) {
      const semester = getCurrentSemester(await client.get(SEMESTER_YEAR));
      namhoc ||= semester.year;
      hocky ||= semester.semester;
    }
    const query = new URLSearchParams({ masv, namhoc: String(namhoc), hocky: String(hocky) });
    return client.get(`${EXAM_SCHEDULE}?${query}`);
  }

  async function getDiscoveredPageData(key) {
    const session = await authProvider.ensureSession();
    const endpoints = session.discoveredApis?.[key] || [];
    if (!endpoints.length) {
      throw new Error(`No authenticated GET API request was observed while opening the ${key} page.`);
    }
    const results = [];
    for (const path of endpoints) results.push({ path, data: await client.get(path) });
    return results;
  }

  return {
    get_student_info: {
      description: 'Lấy thông tin sinh viên từ MyBK.',
      inputSchema: { type: 'object', properties: {} },
      handler: () => client.get(STUDENT_INFO),
    },
    get_exam_schedule: {
      description: 'Lấy lịch thi theo học kỳ hiện hành hoặc học kỳ được chỉ định.',
      inputSchema: {
        type: 'object',
        properties: {
          namhoc: { type: 'string', description: 'Năm học.' },
          hocky: { type: 'string', description: 'Học kỳ.' },
        },
      },
      handler: getExamSchedule,
    },
    get_timetable: {
      description: 'Lấy dữ liệu thời khóa biểu từ các API SPA đã quan sát.',
      inputSchema: { type: 'object', properties: {} },
      handler: () => getDiscoveredPageData('timetable'),
    },
    get_grades: {
      description: 'Lấy dữ liệu kết quả học tập từ các API SPA đã quan sát.',
      inputSchema: { type: 'object', properties: {} },
      handler: () => getDiscoveredPageData('grades'),
    },
    get_curriculum_progress: {
      description: 'Lấy tiến độ hoàn thành chương trình đào tạo (thông tin CTĐT, danh sách môn học trong CTĐT và môn học ngoài CTĐT).',
      inputSchema: { type: 'object', properties: {} },
      handler: async () => {
        const [summary, courses, outsideCourses] = await Promise.all([
          client.post('/api/share/ket-qua-hoc-tap/thong-tin-mo-ta-ctdt/v2?tuychon=VIEWONLINE', {}),
          client.post('/api/share/ket-qua-hoc-tap/danh-sach-mon-hoc-ctdt/v2', {}),
          client.post('/api/share/ket-qua-hoc-tap/danh-sach-mon-hoc-ngoai-/v2?tuychon=VIEW_CTDT_SINHVIEN', {}),
        ]);
        return {
          summary: summary?.data ?? summary,
          courses: courses?.data ?? courses,
          outsideCourses: outsideCourses?.data ?? outsideCourses,
        };
      },
    },
    fetch_mybk_api: {
      description: 'Gọi một API MyBK bằng GET với đường dẫn /api/ tương đối.',
      inputSchema: {
        type: 'object',
        properties: { path: { type: 'string', description: 'Đường dẫn tương đối bắt đầu bằng /api/.' } },
        required: ['path'],
      },
      handler: args => client.get(args.path),
    },
    get_dkmh_periods: {
      description: 'Lấy danh sách các đợt đăng ký môn học (ĐKMH) từ MyBK.',
      inputSchema: { type: 'object', properties: {} },
      handler: async () => {
        const html = await client.dkmhGet('/dkmh/dangKyMonHocForm.action');
        const periods = [];
        const rowRegex = /<tr[^>]*onclick="[^"]*ketQuaDangKyView\((\d+)[^"]*"[^>]*>([\s\S]*?)<\/tr>/gi;
        let match;
        while ((match = rowRegex.exec(html)) !== null) {
          const hocKyId = match[1];
          const cells = [...match[2].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(m =>
            m[1].replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim(),
          );
          if (cells.length >= 4) {
            periods.push({
              hocKyId,
              stt: cells[0],
              code: cells[1],
              name: cells[2],
              startTime: cells[3],
              endTime: cells[4] || '',
            });
          }
        }
        return { periods };
      },
    },
    get_dkmh_courses: {
      description: 'Lấy danh sách môn học mở đăng ký và kết quả đăng ký hiện tại của một đợt ĐKMH (theo hocKyId).',
      inputSchema: {
        type: 'object',
        properties: {
          hocKyId: { type: 'string', description: 'ID đợt đăng ký (lấy từ get_dkmh_periods, ví dụ "710" cho HK262_D2).' },
        },
        required: ['hocKyId'],
      },
      handler: async ({ hocKyId }) => {
        const { dotDKId } = await initDkmhPeriod(hocKyId);
        const [coursesHtml, resultHtml] = await Promise.all([
          client.dkmhPost('/dkmh/getDanhSachMonHocDangKy.action', { dotDKId }),
          client.dkmhPost('/dkmh/getKetQuaDangKy.action', {}),
        ]);
        return {
          hocKyId: String(hocKyId),
          dotDKId,
          availableCoursesText: cleanDkmhHtml(coursesHtml),
          registeredResultText: cleanDkmhHtml(resultHtml),
        };
      },
    },
    get_dkmh_registered: {
      description: 'Lấy danh sách các môn đã đăng ký theo đợt đăng ký (hocKyId).',
      inputSchema: {
        type: 'object',
        properties: {
          hocKyId: { type: 'string', description: 'ID đợt đăng ký (lấy từ get_dkmh_periods, ví dụ "710" cho HK262_D2).' },
        },
        required: ['hocKyId'],
      },
      handler: async ({ hocKyId }) => {
        const { dotDKId } = await initDkmhPeriod(hocKyId);
        const resultHtml = await client.dkmhPost('/dkmh/getKetQuaDangKy.action', {});
        const registeredItems = [...resultHtml.matchAll(/xoaKetQuaDangKy\(\s*(\d+)\s*,\s*['"]([^'"]+)['"]/g)].map(m => ({
          ketquaId: m[1],
          courseCode: m[2],
        }));
        return {
          hocKyId: String(hocKyId),
          dotDKId,
          registeredItems,
          registeredResultText: cleanDkmhHtml(resultHtml),
        };
      },
    },
    search_dkmh_courses: {
      description: 'Tìm kiếm môn học mở đăng ký trong một đợt ĐKMH theo mã môn (msmh) để lấy NLMHId.',
      inputSchema: {
        type: 'object',
        properties: {
          hocKyId: { type: 'string', description: 'ID đợt đăng ký (lấy từ get_dkmh_periods).' },
          msmh: { type: 'string', description: 'Mã số môn học hoặc từ khóa (ví dụ "IM5025", để trống hoặc " " để liệt kê).' },
        },
        required: ['hocKyId'],
      },
      handler: async ({ hocKyId, msmh = ' ' }) => {
        const { dotDKId } = await initDkmhPeriod(hocKyId);
        await client.dkmhPost('/dkmh/getDanhSachMonHocDangKy.action', { dotDKId });
        const searchHtml = await client.dkmhPost('/dkmh/searchMonHocDangKy.action', { msmh: String(msmh) });
        const monHocIds = [...searchHtml.matchAll(/getThongTinNhomLopMonHoc\([^,]+,\s*(\d+)/g)].map(m => m[1]);
        const groups = [];
        for (const monHocId of [...new Set(monHocIds)].slice(0, 10)) {
          const groupHtml = await client.dkmhPost('/dkmh/getThongTinNhomLopMonHoc.action', { monHocId });
          const nlmhIds = [...groupHtml.matchAll(/dangKyNhomLopMonHoc\([^,]+,\s*(\d+)/g)].map(m => m[1]);
          groups.push({ monHocId, nlmhIds: [...new Set(nlmhIds)], text: cleanDkmhHtml(groupHtml) });
        }
        return {
          hocKyId: String(hocKyId),
          dotDKId,
          searchText: cleanDkmhHtml(searchHtml),
          groups,
        };
      },
    },
    register_dkmh_course: {
      description: 'Đăng ký một nhóm lớp môn học (NLMHId) vào đợt đăng ký (hocKyId).',
      inputSchema: {
        type: 'object',
        properties: {
          hocKyId: { type: 'string', description: 'ID đợt đăng ký (lấy từ get_dkmh_periods).' },
          NLMHId: { type: 'string', description: 'ID nhóm lớp môn học (lấy từ search_dkmh_courses).' },
        },
        required: ['hocKyId', 'NLMHId'],
      },
      handler: async ({ hocKyId, NLMHId }) => {
        const { dotDKId } = await initDkmhPeriod(hocKyId);
        await client.dkmhPost('/dkmh/getDanhSachMonHocDangKy.action', { dotDKId });
        const raw = await client.dkmhPost('/dkmh/dangKy.action', { NLMHId: String(NLMHId) });
        let parsed;
        try {
          parsed = JSON.parse(raw);
        } catch {
          parsed = { raw };
        }
        return { hocKyId: String(hocKyId), dotDKId, NLMHId: String(NLMHId), result: parsed };
      },
    },
    delete_dkmh_course: {
      description: 'Hủy/xóa một môn học đã đăng ký (theo ketquaId từ get_dkmh_registered) trong đợt đăng ký (hocKyId).',
      inputSchema: {
        type: 'object',
        properties: {
          hocKyId: { type: 'string', description: 'ID đợt đăng ký (lấy từ get_dkmh_periods).' },
          ketquaId: { type: 'string', description: 'ID kết quả đăng ký (lấy từ registeredItems trong get_dkmh_registered).' },
        },
        required: ['hocKyId', 'ketquaId'],
      },
      handler: async ({ hocKyId, ketquaId }) => {
        const { dotDKId } = await initDkmhPeriod(hocKyId);
        await client.dkmhPost('/dkmh/getDanhSachMonHocDangKy.action', { dotDKId });
        await client.dkmhPost('/dkmh/getKetQuaDangKy.action', {});
        const raw = await client.dkmhPost('/dkmh/xoaKetQuaDangKy.action', { ketquaId: String(ketquaId) });
        let parsed;
        try {
          parsed = JSON.parse(raw);
        } catch {
          parsed = { raw: cleanDkmhHtml(raw) };
        }
        return { hocKyId: String(hocKyId), dotDKId, ketquaId: String(ketquaId), result: parsed };
      },
    },
    get_academic_calendar: {
      description: 'Lấy thông báo Lịch học vụ từ trang hcmut.edu.vn (mặc định năm học 2026-2027).',
      inputSchema: {
        type: 'object',
        properties: {
          slug: {
            type: 'string',
            description: 'Slug bài viết trên hcmut.edu.vn/bai-viet/<slug>. Mặc định: thong-bao-ve-viec-lich-hoc-vu-nam-hoc-2026-2027.',
          },
        },
      },
      handler: async ({ slug = 'thong-bao-ve-viec-lich-hoc-vu-nam-hoc-2026-2027' } = {}) => {
        const res = await fetch(`https://hcmut.edu.vn/api/home/content/item?linkVi=${encodeURIComponent(slug)}`);
        if (!res.ok) throw new Error(`HTTP ${res.status} khi tải lịch học vụ.`);
        const json = await res.json();
        if (json.error || !json.item) throw new Error(json.error || 'Không tìm thấy bài viết lịch học vụ.');
        const titleObj = JSON.parse(json.item.title || '{}');
        const contentObj = JSON.parse(json.item.content || '{}');
        return {
          title: titleObj.vi || titleObj.en || slug,
          url: `https://hcmut.edu.vn/bai-viet/${slug}`,
          content: cleanDkmhHtml(contentObj.vi || contentObj.en || ''),
        };
      },
    },
  };

  async function initDkmhPeriod(hocKyId) {
    await client.dkmhPost('/dkmh/ketQuaDangKyView.action', { hocKyId: String(hocKyId) });
    const dotDkHtml = await client.dkmhPost('/dkmh/getDanhSachDotDK.action', { hocKyId: String(hocKyId) });
    const dotMatch =
      dotDkHtml.match(/getLichDangKyByDotDKId\([^,]+,\s*(\d+)/) ||
      dotDkHtml.match(/id=['"]dotDKId(\d+)['"]/i) ||
      dotDkHtml.match(/dotDKId['":=\s]+(\d+)/i);
    if (!dotMatch) throw new Error(`Không tìm thấy dotDKId cho hocKyId=${hocKyId}.`);
    const dotDKId = dotMatch[1];
    await client.dkmhPost('/dkmh/getLichDangKy.action', { dotDKId, dotDKHocVienId: dotDKId });
    return { dotDKId };
  }

  function cleanDkmhHtml(html) {
    return html
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<\/(tr|div|p|li|h\d)>/gi, '\n')
      .replace(/<\/(td|th)>/gi, '\t')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n\s*\n+/g, '\n')
      .trim();
  }
}

module.exports = { createTools, getStudentCode, getCurrentSemester };
