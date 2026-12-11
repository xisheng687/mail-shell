export function BrandMark({ size = 24 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="28" height="28" rx="7" fill="#336DF4" />
      <path
        d="M6.5 9.5C6.5 8.67 7.17 8 8 8H20C20.83 8 21.5 8.67 21.5 9.5V18.5C21.5 19.33 20.83 20 20 20H8C7.17 20 6.5 19.33 6.5 18.5V9.5Z"
        stroke="#FFFFFF"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path
        d="M7.25 9.5L14 14.5L20.75 9.5"
        stroke="#FFFFFF"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="21.5" cy="7.5" r="3" fill="#22C98E" stroke="#FFFFFF" strokeWidth="1.5" />
    </svg>
  );
}
