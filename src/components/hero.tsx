"use client";

import Link from "next/link";
import { motion, Variants } from "framer-motion";
import { ShieldCheck, ArrowRight } from "lucide-react";
import { AvatarCard } from "@/components/website-ailana";

export default function Hero() {
  const containerVariants: Variants = {
    hidden: { opacity: 0 },
    show: {
      opacity: 1,
      transition: {
        staggerChildren: 0.15,
        delayChildren: 0.1,
      },
    },
  };

  const itemVariants: Variants = {
    hidden: { opacity: 0, y: 20 },
    show: {
      opacity: 1,
      y: 0,
      transition: { duration: 0.8, ease: "easeOut" },
    },
  };

  const cardVariants: Variants = {
    hidden: { opacity: 0, x: 40, scale: 0.97 },
    show: {
      opacity: 1,
      x: 0,
      scale: 1,
      transition: { duration: 0.9, ease: "easeOut", delay: 0.3 },
    },
  };

  return (
    <section
      id="hero"
      className="relative min-h-[100svh] flex flex-col overflow-hidden"
    >
      {/* Background radial gradient for depth */}
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,_var(--bg-secondary)_0%,_var(--bg-primary)_100%)] -z-10" />

      {/* Subtle Grid Pattern */}
      <div className="absolute inset-0 bg-[linear-gradient(to_right,#80808012_1px,transparent_1px),linear-gradient(to_bottom,#80808012_1px,transparent_1px)] bg-[size:40px_40px] [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,#000_70%,transparent_100%)] -z-10" />

      {/* Main content — vertically centered */}
      <div className="flex-1 flex items-center pt-28 sm:pt-36 md:pt-40 pb-8 px-5 sm:px-8 md:px-12 lg:px-20 xl:px-24">
        <div className="max-w-7xl mx-auto w-full flex flex-col lg:flex-row items-center lg:items-center gap-10 lg:gap-12 xl:gap-16">
          {/* Left side — Text + CTA (vertically centered against avatar card) */}
          <motion.div
            className="flex-1 min-w-0 flex flex-col items-center lg:items-start text-center lg:text-left"
            variants={containerVariants}
            initial="hidden"
            animate="show"
          >
            {/* Hero Trust Anchor */}
            <motion.div variants={itemVariants} className="mb-6 lg:mb-10">
              <Link
                href="/security"
                className="group flex items-center justify-center lg:justify-start gap-2 px-4 py-2 rounded-full bg-white/[0.03] border border-white/10 hover:bg-white/[0.08] hover:border-brand-teal/30 transition-all cursor-pointer backdrop-blur-sm"
              >
                <ShieldCheck className="w-4 h-4 text-brand-teal opacity-80 group-hover:opacity-100 group-hover:scale-110 transition-all" />
                <span className="text-xs text-text-muted group-hover:text-white transition-colors">
                  Review our{" "}
                  <span className="font-semibold text-text-primary group-hover:text-brand-teal transition-colors">
                    Security & Compliance Standards
                  </span>
                </span>
                <ArrowRight className="w-3.5 h-3.5 opacity-0 -ml-3 group-hover:opacity-100 group-hover:translate-x-1.5 transition-all text-brand-teal" />
              </Link>
            </motion.div>

            {/* Main Headline */}
            <motion.h1
              variants={itemVariants}
              className="text-[2rem] sm:text-[2.5rem] lg:text-[3.25rem] lg:leading-[1.12] xl:text-[3.75rem] font-black text-white mb-6 lg:mb-8 tracking-tight"
            >
              Turn Member Interest{" "}
              <br className="hidden sm:block" />
              <span className="text-brand-teal">Into Action with 24/7 Support</span>
            </motion.h1>

            {/* Subheadline / Description */}
            <motion.p
              variants={itemVariants}
              className="text-base lg:text-xl text-text-secondary max-w-xl mb-10 lg:mb-12 font-medium leading-relaxed"
            >
              ConvergentAI helps credit unions and CUSOs turn member intent into
              action with instant answers, guided next steps, and seamless access
              to the right human expert at the moment support is needed, in any
              language.
            </motion.p>

            {/* CTA Button + Powered by — inline on sm+ */}
            <motion.div
              variants={itemVariants}
              className="flex flex-col sm:flex-row items-center gap-4 sm:gap-5"
            >
              <Link
                href="https://convergentai.neetocal.com/meeting-with-david-patten"
                target="_blank"
                rel="noopener noreferrer"
                className="group relative inline-block bg-button-primary-bg text-button-primary-text px-8 py-4 rounded-xl text-sm font-bold uppercase tracking-widest hover:bg-button-primary-hover active:bg-button-primary-active hover:shadow-[0_0_40px_rgba(34,197,204,0.3)] transition-all transform hover:-translate-y-0.5 active:scale-[0.97] cursor-pointer"
              >
                Schedule a Demo
                <div className="absolute inset-0 rounded-xl bg-white/20 opacity-0 group-hover:opacity-100 transition-opacity" />
              </Link>
              <span className="text-sm text-text-muted">
                Powered by Ailana, our 24/7 Member Concierge
              </span>
            </motion.div>
          </motion.div>

          {/* Right side — Ailana Avatar Card */}
          <motion.div
            className="flex-shrink-0 w-full sm:w-[85%] md:w-[70%] lg:w-[45%] xl:w-[43%] flex justify-center"
            variants={cardVariants}
            initial="hidden"
            animate="show"
          >
            <AvatarCard />
          </motion.div>
        </div>
      </div>

      {/* Trust strip — in flow at the bottom, pushed below fold */}
      <motion.div
        className="pt-16 md:pt-20 pb-6 md:pb-8 border-t border-white/10 w-full"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.8, delay: 0.8 }}
      >
        <div className="max-w-5xl mx-auto px-5 sm:px-8 flex flex-col items-center gap-5 md:gap-6">
          <span className="text-[10px] md:text-xs uppercase tracking-[0.4em] font-black text-text-secondary">
            MORTGAGE GUIDANCE ALIGNED WITH INDUSTRY STANDARDS
          </span>
          <div className="flex flex-wrap justify-center items-center gap-6 md:gap-16">
            {["Fannie Mae", "Freddie Mac", "HUD Guidelines"].map((name) => (
              <span
                key={name}
                className="text-white font-black text-base md:text-xl tracking-tighter italic drop-shadow-md"
              >
                {name}
              </span>
            ))}
          </div>
        </div>
      </motion.div>
    </section>
  );
}
