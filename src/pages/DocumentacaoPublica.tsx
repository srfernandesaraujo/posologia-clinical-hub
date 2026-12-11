import { useState } from "react";
import { Link } from "react-router-dom";
import {
  Calculator, FlaskConical, Gamepad2, Users, CreditCard,
  BookOpen, Search, ArrowRight, Shield,
  ChevronDown, ChevronRight, HelpCircle, Microscope, GraduationCap,
  UserPlus, DoorOpen, Brain, Beaker, Dna, HeartPulse, Pill, Scan, Accessibility, Box, LifeBuoy, Trophy, Store,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

interface DocSection {
  id: string;
  title: string;
  icon: any;
  color: string;
  items: { q: string; a: string }[];
}

const sections: DocSection[] = [
  {
    id: "inicio", title: "Primeiros Passos", icon: UserPlus, color: "text-emerald-400 bg-emerald-500/10",
    items: [
      { q: "Como criar uma conta?", a: "Clique em 'Criar Conta' na página inicial, preencha seu nome, e-mail e senha. Após o cadastro, um administrador irá aprovar seu acesso." },
      { q: "Como encontro um simulador ou calculadora específica?", a: "Use Ctrl+K (Cmd+K no Mac) de qualquer tela, ou a busca no topo das páginas Simuladores, Calculadoras e Jogos — ela ignora acentos. Os simuladores estão agrupados em 5 áreas (Terapêutica e farmácia clínica, Ciências básicas, Produção e gestão, Outras profissões, Formação docente), e dá para filtrar só os que têm Modo Desafio ou os que funcionam em Sala Virtual. Toque na estrela de um cartão para favoritá-lo: os favoritos aparecem no topo da página." },
      { q: "Como fazer login?", a: "Acesse a página de Login e utilize seu e-mail e senha cadastrados, ou faça login com sua conta Google." },
      { q: "O que acontece após o cadastro?", a: "Novos cadastros ficam com status 'Pendente' até a aprovação de um administrador. Após aprovação, você terá acesso ao plano Gratuito com limite diário de uso." },
      { q: "Esqueci minha senha, como recupero?", a: "Na tela de login, clique em 'Esqueceu a senha?' e informe seu e-mail. Você receberá um link de redefinição." },
      { q: "A plataforma tem um assistente para tirar dúvidas?", a: "Sim! O Oráculo é um chat de IA disponível para usuários logados que orienta sobre qual ferramenta usar e como aproveitar cada funcionalidade. Dentro de um simulador, ele também pode agir como um preceptor — veja a pergunta sobre isso na seção de Simuladores." },
      { q: "Recebo algum e-mail de revisão ou lembrete de uso?", a: "Sim, toda segunda-feira enviamos um resumo semanal com sugestões de até 5 ferramentas: calculadoras/simuladores que você usou mas não toca há 14+ dias, e calculadoras de categorias que você frequenta mas ainda não abriu. Essa recomendação também aparece em tempo real no Dashboard, no bloco 'Recomendado para você'. Você pode ativar ou desativar o recebimento do e-mail em Minha Conta → Preferências." },
      { q: "Como está organizado o menu lateral?", a: "O menu é dividido em grupos: Início (Painel), Praticar (Simuladores, Calculadoras, Laboratório Virtual, MedView 3D e Jogos Clínicos, com o tamanho do catálogo ao lado), Ensinar (Turmas, Salas Virtuais, Feedback de Simulação e Marketplace — recolhível e aberto por padrão para professores), Meu progresso (Conquistas) e, só para administradores, Administração. Conta, plano, documentação, suporte, idioma e sair ficam no menu do seu avatar, no rodapé da barra lateral (ou no canto superior no celular). No celular, a barra inferior traz Início, Simuladores, Buscar, Calculadoras e Mais (que abre os grupos acima)." },
      { q: "Existe uma busca para encontrar ferramentas rapidamente?", a: "Sim. Pressione Ctrl+K (Cmd+K no Mac) ou clique em 'Buscar…' na barra lateral (no celular, no botão central 'Buscar' da barra inferior). A busca encontra simuladores, calculadoras, bancadas do Laboratório Virtual e páginas, ignora acentos, mostra seus 5 itens recentes e marca com cadeado o que é Premium." },
    ],
  },
  {
    id: "calculadoras", title: "Calculadoras Clínicas", icon: Calculator, color: "text-blue-400 bg-blue-500/10",
    items: [
      { q: "O que são as calculadoras?", a: "São ferramentas de apoio à decisão clínica que calculam scores, índices e fórmulas validadas pela literatura. Exemplos: CKD-EPI, Wells Score, MELD, Vancomicina AUC/MIC, entre outros." },
      { q: "Quantas calculadoras estão disponíveis?", a: "Atualmente a plataforma conta com 34 calculadoras clínicas cobrindo áreas como nefrologia, cardiologia, emergência, farmacologia clínica, endocrinologia, oncologia, pediatria/neonatologia e ginecologia/obstetrícia." },
      { q: "Posso salvar os resultados?", a: "Sim! Usuários autenticados podem salvar cálculos no histórico pessoal, incluindo nome do paciente e data." },
      { q: "Existe limite de uso?", a: "No plano Gratuito há um limite de 3 calculadoras por dia, verificado a cada acesso a uma calculadora (inclusive por link direto ou atualização de página). O plano Premium oferece uso ilimitado." },
      { q: "As calculadoras funcionam sem internet?", a: "Sim! A plataforma pode ser instalada como aplicativo (PWA) e, depois da primeira visita, as 34 calculadoras continuam funcionando offline. Um aviso na tela informa quando você está offline, já que os resultados só são salvos no histórico ao reconectar." },
    ],
  },
  {
    id: "simuladores", title: "Simuladores Interativos", icon: FlaskConical, color: "text-cyan-400 bg-cyan-500/10",
    items: [
      { q: "O que são os simuladores?", a: "São ambientes interativos que reproduzem cenários clínicos, fisiológicos e bioquímicos, permitindo prática segura de raciocínio. A plataforma conta com 111 simuladores." },
      { q: "Quantas categorias de simuladores existem?", a: "Os simuladores estão organizados em 14 categorias: Farmácia Clínica (17), Fisiologia Humana (11), Bioquímica (10), Farmacologia Básica (8), Farmacotécnica (8), Química Farmacêutica (8), Odontologia (8), Fisioterapia (8), Nutrição (8), Genética (8), Farmacoterapia Laboratorial (8), Formação Docente (7), Informática em Saúde (1) e Assistência Farmacêutica (1), além de simuladores criados pelo usuário." },
      { q: "O que é o simulador de Gestão da Cadeia de Suprimentos Farmacêuticos?", a: "É o primeiro simulador da categoria Assistência Farmacêutica: você percorre o ciclo da Assistência Farmacêutica no SUS, com indicadores que reagem às suas decisões. São 6 casos, um por etapa: revisão da REMUME (seleção), programação anual da CAF (consumo médio mensal, estoque de segurança, intervalo de compra), pregão de insulina NPH (pesquisa de preços, julgamento de propostas e parcelamento de entregas), falha de energia na câmara fria (armazenamento e cadeia de frio), rateio de amoxicilina entre UBS (distribuição) e balcão da UBS (dispensação). Cada caso tem uma bancada interativa própria e 6 desafios no Modo Desafio, e o simulador pode ser usado em Salas Virtuais e com casos gerados por IA." },
      { q: "Posso criar meu próprio simulador com IA?", a: "Sim, no plano Premium: em Simuladores, use 'Criar com IA' e descreva o que o simulador deve treinar. A IA escolhe automaticamente 'skills' — modelos de construção por tipo de simulador (revisão de prescrição/PRM, stewardship, monitorização de fármacos, acompanhamento longitudinal, bomba de infusão, interpretação laboratorial, ciclo da Assistência Farmacêutica, dispensação no balcão, cálculos farmacêuticos, farmacologia básica, comunicação/anamnese, farmacovigilância e oncologia) —, monta um simulador de até 7 etapas e faz uma revisão automática de qualidade. A tela mostra quais skills foram usadas e os pontos de qualidade que vale revisar. Entre os tipos de painel há o de 'modelo', com parâmetros ajustáveis por controles deslizantes, fórmulas e gráfico que reagem em tempo real." },
      { q: "O que é o simulador de Prontuário Eletrônico (FHIR)?", a: "É o primeiro simulador da categoria Informática em Saúde: você navega um prontuário clínico longitudinal (2-3 consultas) organizado em abas — Demografia, Problemas, Medicações, Exames e Linha do Tempo. Em cada seção, um botão 'Ver como FHIR' mostra como aquele mesmo dado trafegaria como recurso FHIR real (Patient, Condition, MedicationRequest, Observation, ServiceRequest), em JSON anotado. É pensado para quem quer entender interoperabilidade em saúde na prática, sem precisar programar." },
      { q: "Os casos são gerados por IA?", a: "Sim! A plataforma utiliza inteligência artificial para gerar casos clínicos únicos com diferentes níveis de dificuldade." },
      { q: "Simuladores são gratuitos?", a: "Simuladores são funcionalidades do plano Premium, incluindo os simuladores dinâmicos criados por IA. Usuários gratuitos podem visualizar a lista, mas abrir qualquer simulador (mesmo por link direto) exige assinatura ativa." },
      { q: "O que é o Paciente-IA por Voz?", a: "É um simulador de anamnese e comunicação clínica: você grava perguntas por voz, uma IA transcreve e um paciente simulado por IA responde em texto — revelando a história clínica apenas conforme perguntado — enquanto a resposta é lida em voz alta pelo próprio navegador. Ao final da consulta, uma IA avalia a qualidade da anamnese conduzida (nota de 0 a 100 com rubrica). Além de ser exclusivo do plano Premium como os demais simuladores, ele tem uma restrição própria: limite diário de 15 turnos de voz por usuário, e por ser pensado para prática individual, não está disponível em Salas Virtuais." },
      { q: "Por que às vezes o Oráculo me faz uma pergunta em vez de responder direto?", a: "Quando você está na página de um simulador e teve alguma decisão errada na sua última tentativa individual, o Oráculo assume o papel de preceptor: em vez de entregar a resposta certa de imediato, ele pergunta por que você escolheu aquela opção — o mesmo método do 'preceptor de um minuto' ensinado no simulador de Preceptoria Clínica (Formação Docente). Ele só revela a resposta ideal se você pedir diretamente ou já tiver respondido à pergunta. Fora dessa situação (ou sem erros na última tentativa), o Oráculo continua respondendo normalmente, como um guia de navegação." },
      { q: "O que é o Paciente Digital Contínuo?", a: "É um paciente único que atravessa os 5 simuladores de Fisiologia Humana com caso clínico (Sistema Nervoso Autônomo, Depuração Renal, Equilíbrio Ácido-Base, Regulação Glicêmica e Eletrofisiologia Cardíaca): ao trocar de simulador na mesma sessão, cada um herda baselines influenciados pelo que você fez nos outros — por exemplo, um tônus simpático elevado no SNA reduz a perfusão renal herdada na Depuração Renal. Um painel dentro de cada simulador mostra o que foi herdado, e a página 'Painel do Paciente Contínuo' (dentro de Fisiologia Humana) mostra o snapshot completo. É exclusivo do uso individual fora de Sala Virtual, e o estado fica salvo apenas na sua sessão do navegador (sessionStorage) — não é sincronizado entre dispositivos e você pode zerá-lo a qualquer momento com o botão 'Novo Paciente'." },
    ],
  },
  {
    id: "odonto-fisio-nutri", title: "Odontologia, Fisioterapia e Nutrição", icon: Scan, color: "text-orange-400 bg-orange-500/10",
    items: [
      { q: "O que são os simuladores de Odontologia?", a: "São 8 simuladores com SVG interativo cobrindo odontograma, endodontia, periodontograma, anestesiologia, cefalometria, radiografia, farmacologia odontológica e cirurgia/exodontia (Pell & Gregory)." },
      { q: "O que são os simuladores de Fisioterapia?", a: "São 8 simuladores para avaliação funcional: goniometria articular, avaliação postural (simetrógrafo), força muscular (Oxford/MRC), dermátomos, fisioterapia respiratória, eletroterapia, testes ortopédicos especiais e escala de Berg." },
      { q: "O que são os simuladores de Nutrição?", a: "São 8 simuladores abrangendo avaliação nutricional antropométrica, triagem (NRS-2002), cálculo de necessidades energéticas, terapia enteral (TNE), parenteral (TNP), disfagia, nutrição renal e nutrição materno-infantil." },
    ],
  },
  {
    id: "formacao-docente", title: "Formação Docente", icon: GraduationCap, color: "text-rose-400 bg-rose-500/10",
    items: [
      { q: "O que é a categoria Formação Docente?", a: "São 7 simuladores exclusivos para treinamento pedagógico de professores, cobrindo feedback formativo (Pendleton/R2C2/ALOBA), elaboração de questões (Bloom), condução de caso PBL/TBL, planejamento de aula por competências (DCNs), gestão de sala com incidentes críticos, avaliação por rubrica OSCE e preceptoria clínica (One-Minute Preceptor)." },
      { q: "Preciso ser professor para usar?", a: "Não! Embora focados em docentes, os simuladores de formação podem ser usados por qualquer aluno de licenciatura, pós-graduação em docência ou profissional interessado em pedagogia da saúde." },
      { q: "Como funciona a pontuação?", a: "Cada simulador avalia as escolhas do usuário em critérios pedagógicos específicos (empatia, assertividade, alinhamento construtivo, calibração) e atribui uma pontuação percentual." },
    ],
  },
  {
    id: "laboratorio", title: "Laboratório Virtual", icon: Microscope, color: "text-purple-400 bg-purple-500/10",
    items: [
      { q: "O que é o Laboratório Virtual?", a: "É um ambiente com 11 bancadas de pesquisa modulares onde o usuário conduz experimentos sequenciais — cada módulo depende dos resultados do anterior, simulando uma experiência real de bancada." },
      { q: "Quais bancadas estão disponíveis?", a: "Desenvolvimento de Fármacos, Microbiologia, Toxicologia, Farmacogenômica, Estabilidade, Controle de Qualidade, Epidemiologia, Biotecnologia, Simulação Realística, Perícia Forense e Modelagem Molecular." },
      { q: "Como funciona o fluxo modular?", a: "Cada bancada tem 4 módulos experimentais + 1 módulo de mini-relatório. O módulo 2 só desbloqueia após completar o módulo 1, e assim por diante. Suas escolhas iniciais impactam diretamente os resultados dos módulos seguintes." },
      { q: "O que é o mini-relatório?", a: "É o módulo final de cada bancada onde você escreve hipótese, resultados e conclusão sobre o experimento realizado. Pode exportar o relatório completo em PDF com os dados de todos os módulos." },
      { q: "Os laboratórios funcionam em Salas Virtuais?", a: "Sim! Professores podem adicionar bancadas do laboratório como atividades em salas virtuais. Os resultados (decisões, relatório e score) aparecem no Analytics do professor com gráfico radar e detalhamento completo." },
      { q: "O Laboratório Virtual é gratuito?", a: "Não, é uma funcionalidade exclusiva do plano Premium — todas as 11 bancadas exigem assinatura ativa, mesmo ao acessar por link direto." },
    ],
  },
  {
    id: "medview3d", title: "MedView 3D", icon: Box, color: "text-indigo-400 bg-indigo-500/10",
    items: [
      { q: "O que é o MedView 3D?", a: "É um visualizador de modelos 3D anatômicos e de procedimentos clínicos, organizado em 6 categorias: Ortopedia e Traumatologia, Cardiologia Intervencionista, Odontologia e Bucomaxilofacial, Farmacologia e Dispositivos, Dermatologia e Cirurgia Plástica e Cirurgia Geral." },
      { q: "Como funcionam os modelos 3D?", a: "Os modelos são embutidos via Sketchfab/Z-Anatomy e permitem rotação, zoom e exploração interativa de estruturas anatômicas e etapas de procedimentos." },
      { q: "O MedView 3D é gratuito?", a: "Não, é uma funcionalidade exclusiva do plano Premium, com acesso bloqueado por rota mesmo para quem chega por um link direto." },
    ],
  },
  {
    id: "jogos", title: "Jogos Clínicos", icon: Gamepad2, color: "text-amber-400 bg-amber-500/10",
    items: [
      { q: "O que são os Jogos Clínicos?", a: "São jogos educativos com mecânicas diversas (quiz, tabuleiro, aventura, RPG) que testam conhecimentos em farmacologia, fisiologia e clínica de forma divertida." },
      { q: "Quantos jogos estão disponíveis?", a: "A plataforma possui mais de 20 jogos incluindo Milionário da Farmacologia, Código Azul, Detetive Toxicológico, Batalha Naval Clínica, entre outros." },
      { q: "Os jogos utilizam IA?", a: "Sim, os jogos utilizam IA para gerar perguntas, narrativas e cenários dinâmicos." },
      { q: "Existe ranking?", a: "Sim! Os jogos possuem ranking e integram-se ao sistema de gamificação (pontos, badges e streaks)." },
    ],
  },
  {
    id: "gamificacao", title: "Gamificação", icon: Trophy, color: "text-yellow-400 bg-yellow-500/10",
    items: [
      { q: "Como funciona o sistema de pontos, badges e streaks?", a: "Você ganha pontos ao usar calculadoras, simuladores e jogos, conquista badges por marcos de uso (Explorer, Maratonista, etc.) e mantém um streak diário. Tudo isso é visível em 'Conquistas' (grupo 'Meu progresso' do menu, rota /gamificacao), junto com o leaderboard global." },
      { q: "Agora ganho pontos resolvendo um simulador sozinho, fora de uma Sala Virtual?", a: "Sim! Antes, a pontuação por simulador só era dada dentro de Salas Virtuais. Agora, resolver qualquer simulador individualmente também credita pontos, proporcionais ao score que você tirou no caso." },
      { q: "O que é o Mapa de Competências?", a: "É uma aba em 'Conquistas' (/gamificacao) que mostra, por categoria de simulador (Farmácia Clínica, Bioquímica, Farmacologia Básica, etc.), um placar de 0 a 100 que resume o seu desempenho recente naquela área — dando mais peso aos casos resolvidos nos últimos dias do que aos mais antigos. Categorias em que você resolveu poucos casos aparecem à parte, como 'poucos dados ainda', para não sugerir uma confiança que os dados ainda não sustentam." },
      { q: "O Mapa de Competências usa inteligência artificial para prever meu conhecimento?", a: "Não. É uma média ponderada por recência sobre as suas notas reais em cada tentativa — simples e transparente, sem modelo preditivo por trás. Serve como um retrato do seu histórico recente, não uma previsão." },
      { q: "Onde vejo um resumo rápido da minha maestria?", a: "O Painel de Início mostra o bloco Mapa de competências com até 4 áreas e uma barra de domínio para cada uma (só áreas com pelo menos 2 tentativas), com link para o Mapa de Competências completo em Conquistas." },
      { q: "O que são os Créditos de Educação Continuada?", a: "Na mesma aba 'Competências', ao atingir 70% de maestria ponderada com pelo menos 3 simuladores distintos concluídos numa categoria (trilha), você pode emitir um certificado de trilha concluída em PDF, com um código de verificação público. É um recurso exclusivo do plano Premium, e a elegibilidade é recalculada no servidor a partir do seu histórico real — nunca confiando apenas no que aparece na tela." },
      { q: "O certificado de educação continuada é reconhecido pelos conselhos profissionais (CFF, CRF, CFM)?", a: "Não automaticamente. É um certificado verificável (PDF + verificação pública por código, no mesmo espírito do certificado OSCE), não um Open Badge/Verifiable Credential assinado digitalmente, e a plataforma não tem nenhuma integração com conselhos profissionais. O próprio certificado deixa isso explícito: o reconhecimento formal como crédito de educação continuada depende de um trâmite institucional próprio, fora do escopo da plataforma." },
      { q: "Qual a diferença entre o crédito de educação continuada e o certificado OSCE?", a: "O certificado OSCE é emitido pelo professor e escopado a uma sala/prova específica (Atividade Simulada com várias estações). Já o crédito de educação continuada é emitido pelo próprio aluno, por trilha (categoria de simulador), e cobre qualquer uso da plataforma — dentro ou fora de Salas Virtuais." },
      { q: "Como alguém verifica um crédito de educação continuada?", a: "Acessando /verificar-credito/ seguido do código impresso no certificado — sem precisar de conta ou login. A página mostra nome do aluno, trilha, carga horária, maestria e data de emissão, e avisa se o crédito foi revogado." },
    ],
  },
  {
    id: "marketplace", title: "Marketplace", icon: Store, color: "text-fuchsia-400 bg-fuchsia-500/10",
    items: [
      { q: "O que é o Marketplace?", a: "É um espaço onde usuários podem publicar calculadoras que criaram (com o gerador de IA) para que outras pessoas usem, além de poder avaliar e comentar as ferramentas publicadas." },
      { q: "O que significa o selo 'Validado clinicamente'?", a: "É um selo (ícone de escudo) que aparece nos cards do Marketplace quando um administrador da plataforma revisou manualmente a calculadora e confirmou que a fórmula e os campos estão corretos. Só calculadoras aprovadas por um admin recebem o selo." },
      { q: "Toda calculadora publicada é revisada antes de aparecer no Marketplace?", a: "A publicação é imediata — você não espera aprovação para compartilhar sua calculadora. Mas assim que ela é publicada, uma auditoria automática de IA analisa a fórmula e os campos contra a literatura clínica. Se essa auditoria identificar um risco real (fórmula errada, faixa de referência incorreta, etc.), a calculadora é removida do Marketplace automaticamente até um administrador revisar." },
      { q: "Uma calculadora sem o selo é perigosa?", a: "Não necessariamente — o selo indica revisão humana confirmada, não a ausência dele. Use o mesmo bom senso clínico que usaria com qualquer ferramenta de terceiros até que ela seja validada." },
    ],
  },
  {
    id: "salas", title: "Salas Virtuais", icon: DoorOpen, color: "text-teal-400 bg-teal-500/10",
    items: [
      { q: "O que são Salas Virtuais?", a: "São ambientes colaborativos onde professores criam sessões de simulação para que alunos participem em tempo real. Cada sala possui um PIN de 6 dígitos." },
      { q: "Como os alunos acessam?", a: "Alunos não precisam de conta! Basta inserir o PIN da sala na página inicial e informar seu nome." },
      { q: "O professor acompanha os resultados?", a: "Sim, o professor tem um dashboard com Analytics completo: pontuação, gráfico radar de decisões, ações detalhadas, tempo gasto e relatórios de laboratório." },
      { q: "Quem pode criar salas?", a: "Criação exclusiva para usuários Premium, professores convidados e administradores." },
      { q: "Posso usar laboratórios nas salas?", a: "Sim! As salas suportam tanto simuladores (111) quanto bancadas do Laboratório Virtual (11). O professor escolhe entre 'Simuladores' ou 'Laboratórios' no momento da criação." },
      { q: "Como funciona o trabalho em grupo dentro da sala?", a: "Quando o professor atribui grupos, o primeiro aluno a entrar vira líder: só ele marca alternativas, avança e envia. Os demais são observadores e acompanham tudo em tempo real. Um banner mostra os papéis e quem está online; o líder pode passar a liderança a um colega, e um observador pode assumir se o líder ficar mais de 90 segundos sem sinal. Se o líder recarregar a página, o progresso é recuperado." },
      { q: "O que é o modo 'Todos do grupo respondem (estilo TBL)'?", a: "É uma opção do professor na sala. Em vez de um líder único, todos os membros do grupo respondem por conta própria, e cada envio registra o nome e o e-mail de quem enviou, exibido ao professor em 'Enviado por'. Por enquanto a plataforma não compara automaticamente as respostas individuais com a do grupo." },
      { q: "Posso criar roteiros com múltiplas atividades?", a: "Sim! No modo 'Atividade Simulada' é possível compor um roteiro multi-etapas com diferentes simuladores, laboratórios e — para casos que pedem trabalho em equipe simultâneo — a atividade 'Caso em Equipe (ao vivo)', cada uma com enunciado pedagógico personalizado." },
      { q: "O que é o 'Caso em Equipe (ao vivo)'?", a: "É um tipo de atividade em que vários alunos assumem papéis diferentes — médico, farmacêutico e enfermagem — no mesmo caso clínico ao mesmo tempo, veem uma linha do tempo compartilhada evoluir em tempo real e podem receber intercorrências que o professor injeta ao vivo. Por enquanto há um caso-piloto disponível ('Sepse grave — admissão na UTI'). Ao encerrar a sessão, cada participante recebe automaticamente uma nota que aparece no Analytics, junto dos demais simuladores." },
      { q: "Como o professor conduz uma sessão de Caso em Equipe?", a: "Ao adicionar a atividade 'Caso em Equipe (ao vivo)' no roteiro de uma Atividade Simulada, um botão 'Abrir sessão ao vivo' aparece nos detalhes da sala. Lá o professor inicia a sessão, acompanha quem já escolheu qual papel e quem está online, injeta as intercorrências do roteiro do caso e, ao final, encerra a sessão — o que gera automaticamente a submissão de cada participante." },
      { q: "O que é o sinal de risco por aluno no Analytics?", a: "É um alerta (badge 'Observar' ou 'Atenção') calculado automaticamente a partir dos dados que a plataforma já coleta — sem usar IA — combinando três sinais: queda de nota entre as submissões mais antigas e as mais recentes do aluno, atividades começadas e não concluídas (ou uma sala em que o aluno nunca enviou nada), e tempo de resposta muito diferente da turma numa mesma atividade. Aparece na tabela 'Desempenho por aluno', tanto em Salas Virtuais → Analytics quanto na página de cada turma." },
      { q: "O que é o agente Revisor nas Salas Virtuais?", a: "É um agente de IA opcional que o professor pode ligar ao criar ou editar a sala (em 'Agentes de IA na atividade'; vem desligado por padrão). Em qualquer Sala Virtual, no Modo Desafio, o grupo escreve uma justificativa (mínimo de 40 caracteres, respondida pelo líder do grupo) depois de confirmar a alternativa e antes de ver o resultado. Com o Revisor ligado, ao fim do caso o grupo recebe um feedback com o que fez bem, pontos que passaram despercebidos e uma pergunta para discutir. O professor, além disso, vê no Analytics as justificativas e uma classificação de qualidade (sólida, parcial ou fraca), que os alunos não veem. Fora de Salas Virtuais nada muda. Outro agente, o Paciente, está planejado, mas ainda não existe." },
      { q: "O que é o Colega questionador nas Salas Virtuais?", a: "É um agente de IA opcional que o professor liga ao criar ou editar a sala (em 'Agentes de IA na atividade'; vem desligado por padrão). Depois do resultado de um desafio, se o grupo respondeu muito rápido (menos de 15 segundos) ou a justificativa não citou números do caso, o grupo recebe uma pergunta de provocação, que não tem certo ou errado e não entra na nota. O grupo precisa responder para avançar (até 3 perguntas por caso). Se a IA falhar, o desafio simplesmente segue. Cada grupo tem a sua própria conversa, e a pergunta e a resposta só o professor vê, no Analytics. Com o agente ligado, o grupo também justifica cada decisão." },
      { q: "O que é o Paciente reativo nas Salas Virtuais?", a: "É um agente de IA opcional que o professor liga ao criar ou editar a sala (em 'Agentes de IA na atividade', opção 'Paciente reativo'; vem desligado por padrão). O paciente abre o caso contando a queixa e, depois do resultado de cada desafio (até 3 reações por caso), reage à conduta do grupo. Nos dois momentos a tela escurece e o grupo precisa responder ao paciente com as próprias palavras para continuar; às vezes (até 2 por caso) ele faz uma pergunta leiga, como um paciente real faria. Se o Colega questionador abrir no mesmo desafio, o paciente só fala, sem exigir resposta. Ele só fala do que está no caso e dos números que o simulador calculou, e nunca diz se a conduta está certa. Ele funciona nos 8 simuladores de Farmacoterapia Laboratorial (Hepatopatia, Função Renal, Infecção, Ácido-Base, Hemograma, Coagulação, Dislipidemia e Glicemia) e em 4 de Farmacologia Clínica (Manejo da Dor, Inflamação e AINEs, Infecções e Antibioticoterapia e Tratamento da Asma); nos demais a opção não tem efeito. Se a IA falhar, o desafio simplesmente segue. A reação, a pergunta e a resposta só o professor vê, no Analytics." },
      { q: "O que é o certificado OSCE?", a: "Quando o professor monta uma 'Atividade Simulada' (roteiro com várias estações avaliadas) e um aluno completa todas elas, é possível emitir um certificado com a nota final, o desempenho detalhado por competência (agrupado pela mesma categoria usada no Mapa de Competências) e um sinal leve de integridade da prova — quantas vezes o aluno trocou de aba/perdeu o foco ou saiu da tela-cheia durante as estações, sem qualquer uso de webcam. O certificado é gerado em PDF com um código de verificação único e pode ser revogado pelo professor a qualquer momento." },
      { q: "Como alguém verifica se um certificado OSCE é válido?", a: "Acessando /verificar-certificado/ seguido do código impresso no certificado — não é preciso ter conta nem estar logado. A página mostra nome do aluno, prova, nota final, data de emissão e desempenho por competência, e avisa se o certificado foi revogado." },
      { q: "O que é a trilha de raciocínio explicável no Feedback de Simulação?", a: "O Feedback de Simulação é uma ferramenta do professor que conversa sobre o desempenho de uma sala usando modelos pedagógicos (Pendleton, R2C2, SBI, ALOBA, Mini-CEX). Ao clicar em 'Finalizar e salvar avaliação', a IA converte a conversa inteira numa cadeia de critérios auditável: o instrumento pedagógico aplicado, cada critério avaliado com a observação real da sala que fundamentou o julgamento, a referência usada e o veredito, além de um resumo final. Essa cadeia fica salva permanentemente e aparece na lista 'Avaliações salvas nesta sala', podendo ser reaberta a qualquer momento — mesmo depois de recarregar a página." },
    ],
  },
  {
    id: "suporte", title: "Suporte Técnico", icon: LifeBuoy, color: "text-sky-400 bg-sky-500/10",
    items: [
      { q: "Como abro um chamado de suporte?", a: "Abra o menu do seu avatar (rodapé da barra lateral, ou canto superior no celular) e escolha 'Suporte e contato' (usuário logado), clique em 'Novo Chamado' e informe assunto, categoria (bug, dúvida, financeiro, sugestão ou outro), descrição e, se quiser, um anexo." },
      { q: "Como acompanho meu chamado?", a: "A página Suporte lista todos os seus chamados com status (Aberto, Em Andamento, Resolvido ou Fechado) e prioridade. Você pode responder na thread a qualquer momento — responder um chamado Resolvido ou Fechado o reabre automaticamente." },
      { q: "Recebo notificação quando meu chamado é respondido?", a: "Sim, você recebe um e-mail assim que a equipe responder ao seu chamado." },
      { q: "Preciso enviar print de erro junto do chamado?", a: "Não é obrigatório: ao abrir o chamado, a plataforma já captura automaticamente informações técnicas do seu navegador (rota, resolução de tela e idioma) para ajudar no diagnóstico. Anexar um arquivo é opcional." },
      { q: "Onde fica o formulário 'Fale conosco'?", a: "No fim da página Suporte (/suporte). Ele não aparece mais na barra lateral." },
    ],
  },
  {
    id: "planos", title: "Planos e Pagamento", icon: CreditCard, color: "text-green-400 bg-green-500/10",
    items: [
      { q: "Quais planos estão disponíveis?", a: "Oferecemos Gratuito (com limite diário de calculadoras) e Premium (acesso ilimitado a calculadoras, 111 simuladores, 11 bancadas de laboratório, jogos, salas virtuais com analytics, formação docente, relatórios PDF e emissão de créditos de educação continuada)." },
      { q: "Existe algum limite de uso mesmo no plano Premium?", a: "Sim, em um único caso: o simulador Paciente-IA por Voz (Farmácia Clínica) tem um limite diário de 15 turnos de voz por usuário, mesmo para assinantes Premium — é a única funcionalidade da plataforma com custo real de IA a cada interação em tempo real (transcrição de voz + resposta do paciente + avaliação final). Os demais recursos Premium (calculadoras, os demais simuladores, laboratório virtual, MedView 3D) não têm limite diário de uso." },
      { q: "Como faço upgrade para Premium?", a: "Abra o menu do seu avatar, escolha 'Plano e assinatura' (página de Planos) e clique em 'Assinar Premium'. Pagamento seguro pelo Stripe." },
      { q: "Posso cancelar a qualquer momento?", a: "Sim, o cancelamento pode ser solicitado pelo portal do cliente Stripe." },
      { q: "Quais formas de pagamento são aceitas?", a: "Cartão de crédito e débito via Stripe, com suporte a bandeiras internacionais." },
    ],
  },
];

export default function DocumentacaoPublica() {
  const [search, setSearch] = useState("");
  const [openSection, setOpenSection] = useState<string | null>("inicio");
  const [openItems, setOpenItems] = useState<Set<string>>(new Set());

  const toggleItem = (key: string) => {
    setOpenItems(prev => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
  };

  const filteredSections = sections.map(s => ({
    ...s,
    items: s.items.filter(i =>
      !search || i.q.toLowerCase().includes(search.toLowerCase()) || i.a.toLowerCase().includes(search.toLowerCase())
    ),
  })).filter(s => s.items.length > 0);

  return (
    <div className="overflow-hidden">
      {/* Hero */}
      <section className="relative py-16 md:py-24">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_60%_at_50%_-20%,hsl(168_80%_36%/0.12),transparent)]" />
        <div className="relative container mx-auto px-4 text-center max-w-3xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-4 py-1.5 mb-6">
            <BookOpen className="h-4 w-4 text-emerald-400" />
            <span className="text-xs font-semibold text-emerald-400 uppercase tracking-wide">Central de Ajuda</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-white mb-4">Documentação do Posologia Clinical Hub</h1>
          <p className="text-white/50 mb-8">Encontre respostas sobre todas as funcionalidades da plataforma — calculadoras, 111 simuladores, 11 bancadas de laboratório, MedView 3D, jogos, formação docente, salas virtuais e mais.</p>
          <div className="relative max-w-md mx-auto">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-white/30" />
            <Input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Buscar na documentação..."
              className="pl-11 bg-white/[0.06] border-white/10 text-white placeholder:text-white/30 h-12"
            />
          </div>
        </div>
      </section>

      {/* Sections */}
      <section className="pb-20">
        <div className="container mx-auto px-4 max-w-3xl space-y-4">
          {filteredSections.map(section => (
            <div key={section.id} className="rounded-2xl border border-white/[0.06] bg-white/[0.02] overflow-hidden">
              <button
                onClick={() => setOpenSection(openSection === section.id ? null : section.id)}
                className="w-full flex items-center gap-3 p-5 text-left hover:bg-white/[0.03] transition-colors"
              >
                <div className={`rounded-xl p-2.5 ${section.color}`}>
                  <section.icon className="h-5 w-5" />
                </div>
                <span className="text-white font-semibold flex-1">{section.title}</span>
                <span className="text-white/20 text-xs">{section.items.length} tópicos</span>
                <ChevronDown className={`h-4 w-4 text-white/30 transition-transform ${openSection === section.id ? "rotate-180" : ""}`} />
              </button>
              {openSection === section.id && (
                <div className="border-t border-white/[0.04] divide-y divide-white/[0.04]">
                  {section.items.map((item, i) => {
                    const key = `${section.id}-${i}`;
                    const isOpen = openItems.has(key);
                    return (
                      <div key={key}>
                        <button
                          onClick={() => toggleItem(key)}
                          className="w-full flex items-center gap-3 px-5 py-4 text-left hover:bg-white/[0.02] transition-colors"
                        >
                          <HelpCircle className="h-4 w-4 text-white/20 shrink-0" />
                          <span className="text-sm text-white/70 flex-1">{item.q}</span>
                          <ChevronRight className={`h-3.5 w-3.5 text-white/20 transition-transform ${isOpen ? "rotate-90" : ""}`} />
                        </button>
                        {isOpen && (
                          <div className="px-5 pb-4 pl-12">
                            <p className="text-sm text-white/50 leading-relaxed">{item.a}</p>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="pb-20">
        <div className="container mx-auto px-4 max-w-2xl text-center">
          <div className="rounded-2xl border border-white/[0.06] bg-white/[0.03] p-8">
            <HelpCircle className="h-8 w-8 text-emerald-400 mx-auto mb-3" />
            <h3 className="text-lg font-bold text-white mb-2">Não encontrou o que procura?</h3>
            <p className="text-sm text-white/40 mb-6">Entre em contato conosco e teremos prazer em ajudar.</p>
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <Link to="/contato">
                <Button variant="outline" className="border-white/15 text-white/80 hover:bg-white/5">Fale Conosco</Button>
              </Link>
              <Link to="/cadastro">
                <Button className="bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white font-bold gap-2">
                  Criar conta gratuita <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
