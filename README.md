# MyBK HCMUT MCP Server

Model Context Protocol (MCP) server for interacting with **MyBK HCMUT** (`mybk.hcmut.edu.vn`), **DKMH** (`mybk.hcmut.edu.vn/dkmh`), and **HCMUT Academic Calendar** (`hcmut.edu.vn`).

## Features

- **Student & Academic Info**
  - `get_student_info`: Fetch student profile information.
  - `get_exam_schedule`: Fetch exam schedules by semester.
  - `get_timetable`: Fetch weekly/semester class timetable.
  - `get_grades`: Fetch semester and cumulative grades.
  - `get_curriculum_progress`: Fetch curriculum progress, completed credits, GPA, and remaining courses.
  - `get_academic_calendar`: Fetch official HCMUT Academic Calendar announcements from `hcmut.edu.vn`.
  - `fetch_mybk_api`: Generic authenticated MyBK API caller.
- **Course Registration (DKMH)**
  - `get_dkmh_periods`: List available course registration periods.
  - `get_dkmh_courses`: List available courses in a registration period.
  - `get_dkmh_registered`: List currently registered courses in a period.
  - `search_dkmh_courses`: Search open classes by course code.
  - `register_dkmh_course`: Register for a course class.
  - `delete_dkmh_course`: Drop a registered course class.

## Installation

```bash
npm install
```

## Configuration

Set your HCMUT SSO credentials via environment variables (e.g., in your MCP client config `mcp_config.json`):

```json
{
  "mcpServers": {
    "mybk-hcmut": {
      "command": "node",
      "args": ["C:/path/to/mybk-mcp/index.js"],
      "env": {
        "HCMUT_USERNAME": "your_username",
        "HCMUT_PASSWORD": "your_password"
      }
    }
  }
}
```

> **Note:** Never commit `.env` files, cookies, or `mcp_config.json` with real credentials.
