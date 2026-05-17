/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import { useState, useEffect } from "react";
import { supabase } from "@/lib/supabase";
import { motion, AnimatePresence } from "framer-motion";
import { Send, Crosshair, Sparkles, Check } from "lucide-react";

export default function Wavelength({ gameState, players, me }: any) {
  const isHost = me.is_host;
  const isGuesser = gameState.turn_player_id === me.id;
  const guesser = players.find((p: any) => p.id === gameState.turn_player_id);
  const stateData = gameState.state_data || {};

  // For ASKING phase
  const [questions, setQuestions] = useState<Record<string, string>>({});
  
  // For ANSWERING phase
  const [myAnswer, setMyAnswer] = useState("");

  // For GUESSING phase
  const [myGuess, setMyGuess] = useState(5);

  useEffect(() => {
    if (gameState.phase === 'STARTING' && isHost) {
      const initRound = async () => {
        const played = stateData.played || [];
        const remaining = players.filter((p: any) => !played.includes(p.id));
        
        if (remaining.length === 0) {
          // Everyone has played Wavelength! Move to next game or global leaderboard
          // For now just show END
          await supabase.from('game_states').update({ phase: 'GAME_OVER' }).eq('id', gameState.id);
          return;
        }
        
        const nextGuesser = remaining[Math.floor(Math.random() * remaining.length)];
        const targetNumber = Math.floor(Math.random() * 10) + 1;
        
        await supabase.from('game_states').update({
          phase: 'ASKING',
          turn_player_id: nextGuesser.id,
          hidden_value: targetNumber.toString(),
          state_data: {
            ...stateData,
            played: [...played, nextGuesser.id],
            questions: {},
            answers: {},
            guess: null
          }
        }).eq('id', gameState.id);
      };
      initRound();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameState.phase, isHost]);

  const submitQuestions = async () => {
    await supabase.from('game_states').update({
      phase: 'ANSWERING',
      state_data: { ...stateData, questions }
    }).eq('id', gameState.id);
  };

  const submitAnswer = async () => {
    const newAnswers = { ...(stateData.answers || {}), [me.id]: myAnswer };
    const updates: any = { state_data: { ...stateData, answers: newAnswers } };
    
    // Check if all others answered
    const others = players.filter((p: any) => p.id !== guesser?.id);
    if (Object.keys(newAnswers).length === others.length) {
      updates.phase = 'GUESSING';
    }

    await supabase.from('game_states').update(updates).eq('id', gameState.id);
  };

  const submitGuess = async () => {
    const isCorrect = myGuess === parseInt(gameState.hidden_value);
    
    await supabase.from('game_states').update({
      phase: 'RESULTS',
      state_data: { ...stateData, guess: myGuess, correct: isCorrect }
    }).eq('id', gameState.id);

    if (isCorrect) {
       // Fetch current score then add 2
       const { data: pData } = await supabase.from('players').select('score').eq('id', me.id).single();
       if (pData) {
          await supabase.from('players').update({ score: pData.score + 2 }).eq('id', me.id);
       }
    }
  };

  const nextRound = async () => {
    await supabase.from('game_states').update({ phase: 'STARTING' }).eq('id', gameState.id);
  };

  if (gameState.phase === 'STARTING') {
    return <div className="text-center font-mono tracking-widest text-cyan-500 animate-pulse mt-20">INITIALIZING ROUND...</div>;
  }

  return (
    <div className="w-full max-w-2xl mx-auto mt-8 flex flex-col items-center">
      
      {/* HEADER */}
      <div className="text-center mb-8 w-full">
         <h2 className="text-3xl font-black italic text-transparent bg-clip-text bg-linear-to-br from-cyan-400 to-blue-600 uppercase tracking-tighter drop-shadow-[0_0_15px_rgba(8,145,178,0.3)]">Wavelength</h2>
         
         <div className="bg-black/40 border border-white/5 rounded-2xl p-4 mt-6 flex justify-between items-center shadow-lg">
            <div className="flex items-center gap-3">
               <div className="w-12 h-12 rounded-full border border-cyan-500/30 bg-cyan-500/10 flex items-center justify-center">
                  <Crosshair className="text-cyan-400 w-5 h-5" />
               </div>
               <div className="text-left">
                  <div className="text-[10px] font-mono text-cyan-500 uppercase tracking-widest">Guesser</div>
                  <div className="font-bold text-lg">{guesser?.name} {isGuesser && "(You)"}</div>
               </div>
            </div>
            
            {!isGuesser && gameState.phase !== 'RESULTS' && (
               <div className="text-right">
                  <div className="text-[10px] font-mono text-pink-500 uppercase tracking-widest">Target</div>
                  <div className="font-black text-3xl text-pink-500 drop-shadow-[0_0_10px_rgba(236,72,153,0.5)]">{gameState.hidden_value}<span className="text-sm text-pink-500/50">/10</span></div>
               </div>
            )}
         </div>
      </div>

      <AnimatePresence mode="wait">
        {/* ASKING PHASE */}
        {gameState.phase === 'ASKING' && (
          <motion.div key="asking" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }} className="w-full">
             {isGuesser ? (
                <div className="space-y-6 bg-black/60 backdrop-blur-xl border border-white/10 p-8 rounded-[32px]">
                   <div className="text-center mb-6">
                      <h3 className="font-bold text-xl mb-2">Ask your questions</h3>
                      <p className="text-xs text-neutral-400 font-mono">You need to predict a secret number (1-10) based on their answers.</p>
                   </div>
                   
                   {players.filter((p: any) => p.id !== me.id).map((p: any) => (
                      <div key={p.id} className="space-y-2">
                         <label className="text-[10px] font-mono text-cyan-400 uppercase tracking-widest ml-2">Question for {p.name}</label>
                         <input 
                            type="text" 
                            placeholder="e.g. Name a fast car"
                            value={questions[p.id] || ""}
                            onChange={(e) => setQuestions({...questions, [p.id]: e.target.value})}
                            className="w-full bg-white/5 border border-white/10 focus:border-cyan-500/50 text-white rounded-xl p-4 text-sm outline-none transition-all"
                         />
                      </div>
                   ))}
                   
                   <button 
                      onClick={submitQuestions}
                      disabled={Object.keys(questions).length !== players.length - 1}
                      className="w-full mt-6 bg-cyan-600 text-white p-4 rounded-xl font-bold uppercase tracking-widest hover:bg-cyan-500 transition-colors disabled:opacity-50 flex justify-center items-center gap-2"
                   >
                      <Send className="w-4 h-4" /> Send Questions
                   </button>
                </div>
             ) : (
                <div className="bg-white/5 border border-white/5 p-12 rounded-[32px] text-center">
                   <div className="w-8 h-8 rounded-full border-t-2 border-cyan-500 animate-spin mx-auto mb-4" />
                   <div className="font-mono text-xs text-neutral-400 uppercase tracking-widest">Waiting for {guesser?.name} to assign questions...</div>
                </div>
             )}
          </motion.div>
        )}

        {/* ANSWERING PHASE */}
        {gameState.phase === 'ANSWERING' && (
          <motion.div key="answering" initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="w-full">
             {isGuesser ? (
                <div className="bg-white/5 border border-white/5 p-12 rounded-[32px] text-center">
                   <div className="w-8 h-8 rounded-full border-t-2 border-pink-500 animate-spin mx-auto mb-4" />
                   <div className="font-mono text-xs text-neutral-400 uppercase tracking-widest">Waiting for players to answer...</div>
                   
                   <div className="mt-8 space-y-3 text-left max-w-sm mx-auto">
                      {players.filter((p: any) => p.id !== me.id).map((p: any) => (
                         <div key={p.id} className="flex justify-between items-center text-sm border-b border-white/5 pb-2">
                            <span className="text-neutral-500">{p.name}</span>
                            {stateData.answers?.[p.id] ? <Check className="text-green-400 w-4 h-4" /> : <span className="text-neutral-600 text-[10px] uppercase font-mono">Thinking</span>}
                         </div>
                      ))}
                   </div>
                </div>
             ) : (
                <div className="bg-black/60 backdrop-blur-xl border border-white/10 p-8 rounded-[32px]">
                   {stateData.answers?.[me.id] ? (
                      <div className="text-center p-8">
                         <Check className="w-12 h-12 text-green-400 mx-auto mb-4" />
                         <div className="font-bold text-lg">Answer submitted!</div>
                         <div className="text-xs text-neutral-500 font-mono mt-2">Waiting for others...</div>
                      </div>
                   ) : (
                      <div className="space-y-6">
                         <div className="text-center">
                            <div className="text-[10px] font-mono text-pink-500 uppercase tracking-widest mb-2">Target: {gameState.hidden_value}/10</div>
                            <h3 className="text-2xl font-black italic text-cyan-400">&quot;{stateData.questions?.[me.id]}&quot;</h3>
                            <p className="text-xs text-neutral-400 mt-4">Give an answer that represents {gameState.hidden_value} out of 10 for this category.</p>
                         </div>
                         
                         <input 
                            type="text" 
                            placeholder="Your answer..."
                            value={myAnswer}
                            onChange={(e) => setMyAnswer(e.target.value)}
                            className="w-full bg-white/5 border-2 border-white/10 focus:border-pink-500/50 text-white rounded-xl p-5 text-center font-bold text-lg outline-none transition-all"
                         />
                         
                         <button 
                            onClick={submitAnswer}
                            disabled={!myAnswer.trim()}
                            className="w-full bg-pink-600 text-white p-4 rounded-xl font-bold uppercase tracking-widest hover:bg-pink-500 transition-colors disabled:opacity-50"
                         >
                            Lock Answer
                         </button>
                      </div>
                   )}
                </div>
             )}
          </motion.div>
        )}

        {/* GUESSING PHASE */}
        {gameState.phase === 'GUESSING' && (
          <motion.div key="guessing" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full">
             <div className="bg-black/60 backdrop-blur-xl border border-white/10 p-8 rounded-[32px] space-y-8">
                <div className="text-center">
                   <h3 className="font-bold text-xl">The Answers are in!</h3>
                   {isGuesser ? (
                      <p className="text-xs text-cyan-400 font-mono mt-2 uppercase">Slide to predict the hidden number</p>
                   ) : (
                      <p className="text-xs text-neutral-400 font-mono mt-2 uppercase">Waiting for {guesser?.name} to guess...</p>
                   )}
                </div>

                <div className="space-y-4">
                   {players.filter((p: any) => p.id !== gameState.turn_player_id).map((p: any) => (
                      <div key={p.id} className="bg-white/5 p-4 rounded-xl border border-white/5 flex flex-col gap-1">
                         <div className="text-[10px] font-mono text-neutral-500 uppercase tracking-widest">{p.name} was asked:</div>
                         <div className="text-sm text-cyan-400">&quot;{stateData.questions?.[p.id]}&quot;</div>
                         <div className="font-bold text-lg text-white mt-1">{stateData.answers?.[p.id]}</div>
                      </div>
                   ))}
                </div>

                {isGuesser && (
                   <div className="pt-6 border-t border-white/10">
                      <div className="flex justify-between text-pink-500 font-black text-2xl mb-4">
                         <span>1</span>
                         <span className="text-4xl text-white">{myGuess}</span>
                         <span>10</span>
                      </div>
                      <input 
                         type="range" 
                         min="1" max="10" 
                         value={myGuess} 
                         onChange={(e) => setMyGuess(parseInt(e.target.value))}
                         className="w-full accent-pink-500 h-2 bg-white/10 rounded-full appearance-none cursor-pointer"
                      />
                      <button 
                         onClick={submitGuess}
                         className="w-full mt-8 bg-linear-to-r from-pink-600 to-rose-600 text-white p-5 rounded-xl font-black uppercase tracking-widest hover:opacity-90 transition-opacity shadow-[0_0_20px_rgba(225,29,72,0.3)]"
                      >
                         Lock Guess: {myGuess}
                      </button>
                   </div>
                )}
             </div>
          </motion.div>
        )}

        {/* RESULTS PHASE */}
        {gameState.phase === 'RESULTS' && (
          <motion.div key="results" initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="w-full text-center space-y-8">
             <div className={`p-10 rounded-[32px] border ${stateData.correct ? 'bg-green-500/10 border-green-500/50 shadow-[0_0_50px_rgba(34,197,94,0.2)]' : 'bg-red-500/10 border-red-500/50'}`}>
                {stateData.correct ? (
                   <Sparkles className="w-16 h-16 text-green-400 mx-auto mb-4" />
                ) : (
                   <Crosshair className="w-16 h-16 text-red-400 mx-auto mb-4" />
                )}
                
                <h3 className="text-3xl font-black italic uppercase tracking-widest mb-6">
                   {stateData.correct ? <span className="text-green-400">SPOT ON!</span> : <span className="text-red-400">WAY OFF!</span>}
                </h3>

                <div className="grid grid-cols-2 gap-4 max-w-sm mx-auto">
                   <div className="bg-black/40 p-4 rounded-xl border border-white/5">
                      <div className="text-[10px] font-mono text-neutral-500 uppercase tracking-widest mb-1">Target</div>
                      <div className="text-4xl font-black text-pink-500">{gameState.hidden_value}</div>
                   </div>
                   <div className="bg-black/40 p-4 rounded-xl border border-white/5">
                      <div className="text-[10px] font-mono text-neutral-500 uppercase tracking-widest mb-1">Guessed</div>
                      <div className={`text-4xl font-black ${stateData.correct ? 'text-green-400' : 'text-neutral-400'}`}>{stateData.guess}</div>
                   </div>
                </div>

                {stateData.correct && (
                   <div className="mt-8 text-sm font-mono text-green-400 bg-green-500/20 py-2 rounded-full w-max mx-auto px-6 border border-green-500/30">
                      +2 Points to {guesser?.name}
                   </div>
                )}
             </div>

             {isHost && (
                <button 
                   onClick={nextRound}
                   className="bg-white text-black px-8 py-4 rounded-xl font-black uppercase tracking-widest hover:bg-neutral-200 transition-colors"
                >
                   Next Round
                </button>
             )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
