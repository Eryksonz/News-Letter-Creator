interface BrandCrestProps {
  width?: number;
  height?: number;
}

export function BrandCrest({ width = 52, height = 38 }: BrandCrestProps) {
  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 64 46"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0"
      aria-hidden="true"
    >
      {/* Main broadsheet front page */}
      <rect
        x="7"
        y="4"
        width="40"
        height="38"
        rx="1.5"
        strokeWidth="2.6"
        className="fill-white stroke-[#1E3A8A] dark:fill-[#111827] dark:stroke-[#93C5FD]"
      />
      {/* Folded secondary sheet edge */}
      <path
        d="M47 12H54.5C55.9 12 57 13.1 57 14.5V38C57 40.2 55.2 42 53 42H47"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="stroke-[#2563EB] dark:stroke-[#60A5FA]"
      />
      {/* Masthead rule */}
      <line
        x1="14"
        y1="13"
        x2="40"
        y2="13"
        strokeWidth="3.2"
        strokeLinecap="round"
        className="stroke-[#2563EB] dark:stroke-[#60A5FA]"
      />
      {/* Editorial columns */}
      <line
        x1="14"
        y1="21"
        x2="40"
        y2="21"
        strokeWidth="2.2"
        strokeLinecap="round"
        className="stroke-[#1E3A8A] dark:stroke-[#CBD5E1]"
      />
      <line
        x1="14"
        y1="28"
        x2="32"
        y2="28"
        strokeWidth="2.2"
        strokeLinecap="round"
        className="stroke-[#1E3A8A] dark:stroke-[#CBD5E1]"
      />
      <line
        x1="14"
        y1="35"
        x2="36"
        y2="35"
        strokeWidth="2.2"
        strokeLinecap="round"
        className="stroke-[#2563EB] dark:stroke-[#60A5FA]"
      />
    </svg>
  );
}
