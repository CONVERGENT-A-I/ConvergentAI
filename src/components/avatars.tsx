"use client";

import Image from "next/image";
import Link from "next/link";
import { motion, Variants } from "framer-motion";
// Pre-optimized WebP (~80 KB each, was ~1.9 MB PNG) served as-is: the live server's image optimizer took
// 3–6 s per size on a cold cache and the two cards showed only their alt text (David's review, 28 Dec 2026)
import h1 from "../../public/h1.webp";
import h2 from "../../public/h2.webp";
import h3 from "../../public/h3.png";

export default function Avatars() {
  const containerVariants: Variants = {
    hidden: { opacity: 0 },
    show: {
      opacity: 1,
      transition: { staggerChildren: 0.2 },
    },
  };

  const itemVariants: Variants = {
    hidden: { opacity: 0, y: 30 },
    show: { 
      opacity: 1, 
      y: 0, 
      transition: { duration: 0.8, ease: "easeOut" } 
    },
  };

  return (
    <section id="avatars" className="bg-bg-secondary min-h-[100svh] flex flex-col justify-center py-20 md:py-28 px-8 md:px-12 lg:px-24 overflow-hidden">
      <motion.div 
        className="max-w-[1600px] mx-auto w-full"
        variants={containerVariants}
        initial="hidden"
        whileInView="show"
        viewport={{ once: true, margin: "-50px" }}
      >
        {/* Top Grid - Avatar Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-12 md:gap-16 mb-8 md:mb-10">
          {/* BranchPortal Card */}
          <motion.div variants={itemVariants} className="group cursor-pointer">
            <div className="relative aspect-video overflow-hidden rounded-[2.5rem] border border-border-subtle shadow-2xl transition-all duration-700 hover:border-brand-teal/40">
              <Image
                src={h1}
                alt="BranchPortal AI Avatar System"
                fill
                unoptimized
                sizes="(min-width: 768px) 50vw, 100vw"
                className="object-cover transition-transform duration-1000 group-hover:scale-105"
              />
              {/* Overlays */}
              <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-80" />
            </div>
            <p className="mt-10 text-brand-periwinkle text-sm md:text-lg font-black uppercase tracking-[0.25em]">
              BRANCHPORTAL: IN-BRANCH AI CONCIERGE
            </p>
          </motion.div>

          {/* At-Home Engagement Card */}
          <motion.div variants={itemVariants} className="group cursor-pointer">
            <div className="relative aspect-video overflow-hidden rounded-[2.5rem] border border-border-subtle shadow-2xl transition-all duration-700 hover:border-brand-teal/40">
              <Image
                src={h2}
                alt="At-Home 24/7 Digital AI Engagement"
                fill
                unoptimized
                sizes="(min-width: 768px) 50vw, 100vw"
                className="object-cover transition-transform duration-1000 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-80" />
            </div>
            <p className="mt-10 text-brand-periwinkle text-sm md:text-lg font-black uppercase tracking-[0.25em]">
              AT-HOME: ALWAYS-AVAILABLE DIGITAL GUIDANCE
            </p>
          </motion.div>
        </div>

        {/* Professional Separation Line - More Prominent */}
        <motion.div variants={itemVariants} className="w-full h-px bg-white/20 mb-16 md:mb-20" />

        {/* Bottom Grid - Features / Value Props */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-12 md:gap-16 lg:gap-20 mb-24 items-start">
          <motion.div variants={itemVariants} className="space-y-6 max-w-[400px]">
            <h2 className="text-white text-2xl md:text-3xl lg:text-[2.25rem] font-black leading-[1.3] tracking-tighter text-balance">
              Turn moments of member interest into meaningful engagement.
            </h2>
          </motion.div>
          <motion.div variants={itemVariants} className="space-y-6 max-w-[400px]">
            <h2 className="text-white text-2xl md:text-3xl lg:text-[2.25rem] font-black leading-[1.3] tracking-tighter text-balance">
              Deliver approved mortgage guidance aligned with agency standards.
            </h2>
          </motion.div>
          <motion.div variants={itemVariants} className="space-y-6 max-w-[400px]">
            <h2 className="text-white text-2xl md:text-3xl lg:text-[2.25rem] font-black leading-[1.3] tracking-tighter text-balance">
              Route members who need personal support to the right human expert.
            </h2>
          </motion.div>
        </div>

        {/* Bottom CTA Box - Increased size and font */}
        <motion.div variants={itemVariants} className="flex justify-center">
          <a
            href="#schedule-demo"
            className="group relative inline-flex items-center justify-center border border-brand-periwinkle px-8 md:px-16 py-4 md:py-8 rounded-2xl hover:border-brand-teal transition-all overflow-hidden"
          >
            <span className="relative z-10 text-white text-base md:text-lg font-black uppercase tracking-widest group-hover:!text-white transition-colors duration-300 text-center">
              Have Questions? Start Here
            </span>
            <div className="absolute inset-0 z-0 bg-brand-blue/16 transform translate-y-full group-hover:translate-y-0 transition-transform duration-300" />
          </a>
        </motion.div>
      </motion.div>
    </section>
  );
}
