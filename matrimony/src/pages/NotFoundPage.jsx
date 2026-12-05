import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, Home } from 'lucide-react'

export default function NotFoundPage() {
  const navigate = useNavigate()

  return (
    <div className="min-h-screen bg-[#FAF7F1] flex flex-col items-center justify-center px-4 py-12 text-center">
      <div className="w-full max-w-md rounded-2xl border border-[#eadfce] bg-white p-8 shadow-sm">
        <img
          src="/hero/logo/KERALA KALYANS MATRIMONY LOGO-02.png"
          alt="Kerala Kalyans Matrimony"
          className="mx-auto mb-5 h-14 w-auto object-contain"
        />
        <p className="font-sans text-xs font-bold tracking-[0.22em] text-[#bc8b37]">
          PAGE NOT FOUND
        </p>
        <h1 className="font-serif mt-2 text-4xl font-semibold text-[#701C35]">
          404
        </h1>
        <p className="mt-3 text-sm leading-6 text-[#697277]">
          The page you are looking for does not exist or may have been moved.
        </p>

        <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full border border-[#eadfce] bg-[#FAF7F1] px-5 py-2.5 text-xs font-bold text-[#303638] transition hover:border-[#d3a825] cursor-pointer"
          >
            <ArrowLeft size={14} />
            Go Back
          </button>
          <Link
            to="/"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-[#701C35] px-6 py-2.5 text-xs font-bold text-white transition hover:bg-[#511327]"
          >
            <Home size={14} />
            Back to Home
          </Link>
        </div>
      </div>
    </div>
  )
}
