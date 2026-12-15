/** @type {import('next').NextConfig} */
const nextConfig = {
  // /api/workflow는 workflow/ 코드를 실행 중에 경로로 읽어 온다. 빌드가 그 의존 파일을 따라가지 못해
  // 배포 번들에서 빠지므로 직접 포함시킨다.
  outputFileTracingIncludes: {
    "/api/workflow": ["./workflow/*.js", "./agent/p234.js", "./tutor/template.js", "./samples/*.json"],
    "/api/learn": ["./workflow/*.js", "./agent/p234.js", "./tutor/template.js", "./samples/*.json"],
  },
};

export default nextConfig;
