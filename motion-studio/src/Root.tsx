import React from 'react';
import { Composition } from 'remotion';
import {
  PdfStudioGuide,
  PdfStudioGuideProps,
} from './projects/pdf-studio-guide/PdfStudioGuide';
import { PdfStudioGuide2, PdfStudioGuide2Props } from './projects/pdf-studio-guide2/PdfStudioGuide2';
import {
  ObsidianGuide,
  ObsidianGuideProps,
} from './projects/obsidian-guide/ObsidianGuide';
import {
  YaolokPopBumper,
  YaolokNewsIdent,
  JaisangobDawnReveal,
  JaisangobMinimalGold,
} from './projects/logo-bumpers/LogoBumpers';
import {
  BonusYaolokSky,
  BonusJaisangobPeace,
  BonusClipProps,
} from './projects/bonus-clips/BonusClips';
import {
  DEFAULT_SOLAR_PROPS,
  SolarPanelExplainer,
  SolarTimelineProps,
} from './projects/solar-explainer/SolarPanelExplainer';
import {
  DEFAULT_STORY_PROPS,
  StorytellingProps,
  StorytellingTemplate,
} from './templates/StorytellingTemplate';
import {
  DEFAULT_DHUHA_PROPS,
  DhuhaBenefits,
  DhuhaBenefitsProps,
} from './projects/dhuha-benefits/DhuhaBenefits';
import {
  FlatPatience,
  FlatPatienceProps,
  DEFAULT_FLAT_PATIENCE_PROPS,
} from './projects/flat-patience/FlatPatience';
import {
  CosmicPositivity,
  CosmicPositivityProps,
  DEFAULT_COSMIC_PROPS,
} from './projects/cosmic-positivity/CosmicPositivity';
import {
  CpuHowItWorks,
  CpuHowItWorksProps,
  DEFAULT_CPU_PROPS,
} from './projects/cpu-how-it-works/CpuHowItWorks';
import {
  DEFAULT_STUDIO_PROPS,
  StudioEngine,
  StudioProps,
} from './studio/StudioEngine';
import {
  SacredStoryProps,
  SacredStoryReel,
} from './templates/SacredStoryReel';
import {
  DEFAULT_LAST_THIRD_PROPS,
  LastThirdNight,
} from './projects/last-third-night/LastThirdNight';
import {
  DEFAULT_IBLIS_AWARENESS_PROPS,
  IblisAwareness,
} from './projects/iblis-awareness/IblisAwareness';
import {
  DEFAULT_ROOT_CANAL_PROPS,
  RootCanalExplainer,
  RootCanalExplainerProps,
} from './projects/root-canal/RootCanalExplainer';
import { FX_SHOWCASE_FRAMES, FxShowcase } from './projects/fx-showcase/FxShowcase';
import {
  DEFAULT_HIJR_PROPS,
  HijrIsmail,
  HijrIsmailProps,
} from './projects/diorama-hijr/HijrIsmail';
import {
  DEFAULT_ZAMZAM_PROPS,
  ZamzamBeneath,
  ZamzamBeneathProps,
} from './projects/zamzam-beneath/ZamzamBeneath';
import {
  DEFAULT_QUAKE_PROPS,
  QuakeTower,
  QuakeTowerProps,
} from './projects/diorama-quake/QuakeTower';
import {
  DEFAULT_SALT_PROPS,
  SaltFactory,
  SaltFactoryProps,
} from './projects/salt-factory/SaltFactory';
import {
  DEFAULT_DUO_TALK_PROPS,
  DuoTalkProps,
  DuoTalkShowcase,
} from './projects/duo-talk/DuoTalkShowcase';
import { SilhouettePlant, DEFAULT_PLANT_PROPS, type SilhouettePlantProps } from './projects/silhouette-plant/SilhouettePlant';
import { DioramaGiza, DEFAULT_GIZA_PROPS, type GizaProps } from './projects/diorama-giza/DioramaGiza';
import { Manners, DEFAULT_MANNERS_PROPS, type MannersProps } from './projects/silhouette-manners/Manners';
import { ParableEase, DEFAULT_PARABLE_EASE_PROPS, type ParableEaseProps } from './projects/parable-ease/ParableEase';
import { ParablePackets, DEFAULT_PARABLE_PACKETS_PROPS, type ParablePacketsProps } from './projects/parable-packets/ParablePackets';
import { ParableRest, DEFAULT_PARABLE_REST_PROPS, type ParableRestProps } from './projects/parable-rest/ParableRest';
import {
  NoInternetFuture,
  DEFAULT_NO_INTERNET_PROPS,
  type NoInternetFutureProps,
} from './projects/no-internet-future/NoInternetFuture';
import { SilhouetteGaitLab } from './projects/silhouette-thorn/GaitLab';
import {
  DEFAULT_THORN_PROPS,
  ThornPath,
  ThornPathProps,
} from './projects/silhouette-thorn/ThornPath';
import {
  DEFAULT_WAHID_ANDROID_PROPS,
  WahidAndroidGuide,
  type WahidAndroidGuideProps,
} from './projects/wahid-android-guide/WahidAndroidGuide';
import {
  DEFAULT_WAHID_BIOOS_PROPS,
  WahidBioOsGuide,
  type WahidBioOsGuideProps,
} from './projects/wahid-bioos-guide/WahidBioOsGuide';
import { WahidBioOsGuideVertical } from './projects/wahid-bioos-guide/WahidBioOsGuideVertical';
import {
  DEFAULT_PERSONAL_MAP_GUIDE_PROPS,
  PersonalMapGuideVertical,
  type PersonalMapGuideProps,
} from './projects/personal-map-guide/PersonalMapGuideVertical';
import {
  HandControlGuide,
  DEFAULT_HAND_GUIDE_PROPS,
  type HandControlGuideProps,
} from './projects/hand-control-guide/HandControlGuide';
import {
  HandGestureReal,
  DEFAULT_HAND_REAL_PROPS,
  type HandGestureRealProps,
} from './projects/hand-gesture-real/HandGestureReal';
import {
  DEFAULT_KHAIDEE_GUIDE_PROPS,
  KhaideeFamilyGuide,
  type KhaideeFamilyGuideProps,
} from './projects/khaidee-family-guide/KhaideeFamilyGuide';

type SolarCompProps = SolarTimelineProps & Record<string, unknown>;
type StoryCompProps = StorytellingProps & Record<string, unknown>;

const SolarPanelExplainerComp = SolarPanelExplainer as unknown as React.FC<SolarCompProps>;
const StorytellingTemplateComp = StorytellingTemplate as unknown as React.FC<StoryCompProps>;

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="SolarPanelExplainer"
        component={SolarPanelExplainerComp}
        durationInFrames={DEFAULT_SOLAR_PROPS.totalFrames}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_SOLAR_PROPS as SolarCompProps}
        calculateMetadata={({ props }) => ({
          durationInFrames: Math.max(90, props.totalFrames || DEFAULT_SOLAR_PROPS.totalFrames),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="StorytellingVertical"
        component={StorytellingTemplateComp}
        durationInFrames={DEFAULT_STORY_PROPS.totalFrames}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_STORY_PROPS as StoryCompProps}
        calculateMetadata={({ props }) => ({
          durationInFrames: Math.max(90, props.totalFrames || 300),
          fps: 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="DhuhaBenefits"
        component={DhuhaBenefits}
        durationInFrames={DEFAULT_DHUHA_PROPS.totalFrames}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_DHUHA_PROPS}
        calculateMetadata={({ props }: { props: DhuhaBenefitsProps }) => ({
          durationInFrames: Math.max(90, props.totalFrames || DEFAULT_DHUHA_PROPS.totalFrames),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="FlatPatience"
        component={FlatPatience}
        durationInFrames={DEFAULT_FLAT_PATIENCE_PROPS.totalFrames}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_FLAT_PATIENCE_PROPS}
        calculateMetadata={({ props }: { props: FlatPatienceProps }) => ({
          durationInFrames: Math.max(90, props.totalFrames || DEFAULT_FLAT_PATIENCE_PROPS.totalFrames),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="CosmicPositivity"
        component={CosmicPositivity}
        durationInFrames={DEFAULT_COSMIC_PROPS.totalFrames}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_COSMIC_PROPS}
        calculateMetadata={({ props }: { props: CosmicPositivityProps }) => ({
          durationInFrames: Math.max(90, props.totalFrames || DEFAULT_COSMIC_PROPS.totalFrames),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="CpuHowItWorks"
        component={CpuHowItWorks}
        durationInFrames={DEFAULT_CPU_PROPS.totalFrames}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_CPU_PROPS}
        calculateMetadata={({ props }: { props: CpuHowItWorksProps }) => ({
          durationInFrames: Math.max(90, props.totalFrames || DEFAULT_CPU_PROPS.totalFrames),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="StudioEngine"
        component={StudioEngine}
        durationInFrames={DEFAULT_STUDIO_PROPS.totalFrames}
        fps={DEFAULT_STUDIO_PROPS.fps || 30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_STUDIO_PROPS}
        calculateMetadata={({ props }: { props: StudioProps }) => ({
          durationInFrames: Math.max(90, props.totalFrames || DEFAULT_STUDIO_PROPS.totalFrames),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="LastThirdNight"
        component={LastThirdNight}
        durationInFrames={DEFAULT_LAST_THIRD_PROPS.totalFrames}
        fps={DEFAULT_LAST_THIRD_PROPS.fps || 30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_LAST_THIRD_PROPS}
        calculateMetadata={({ props }: { props: SacredStoryProps }) => ({
          durationInFrames: Math.max(
            90,
            props.totalFrames || DEFAULT_LAST_THIRD_PROPS.totalFrames,
          ),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="IblisAwareness"
        component={IblisAwareness}
        durationInFrames={DEFAULT_IBLIS_AWARENESS_PROPS.totalFrames}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_IBLIS_AWARENESS_PROPS}
        calculateMetadata={({ props }: { props: SacredStoryProps }) => ({
          durationInFrames: Math.max(
            90,
            props.totalFrames || DEFAULT_IBLIS_AWARENESS_PROPS.totalFrames,
          ),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="SacredStoryReel"
        component={SacredStoryReel}
        durationInFrames={DEFAULT_LAST_THIRD_PROPS.totalFrames}
        fps={DEFAULT_LAST_THIRD_PROPS.fps || 30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_LAST_THIRD_PROPS}
        calculateMetadata={({ props }: { props: SacredStoryProps }) => ({
          durationInFrames: Math.max(
            90,
            props.totalFrames || DEFAULT_LAST_THIRD_PROPS.totalFrames,
          ),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="RootCanalExplainer"
        component={RootCanalExplainer}
        durationInFrames={DEFAULT_ROOT_CANAL_PROPS.totalFrames}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_ROOT_CANAL_PROPS}
        calculateMetadata={({ props }: { props: RootCanalExplainerProps }) => ({
          durationInFrames: Math.max(
            90,
            props.totalFrames || DEFAULT_ROOT_CANAL_PROPS.totalFrames,
          ),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="DioramaSaltFactory"
        component={SaltFactory as React.ComponentType<Partial<SaltFactoryProps> & Record<string, unknown>>}
        durationInFrames={DEFAULT_SALT_PROPS.totalFrames}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_SALT_PROPS as Partial<SaltFactoryProps> & Record<string, unknown>}
        calculateMetadata={({ props }: { props: Partial<SaltFactoryProps> & Record<string, unknown> }) => ({
          durationInFrames: Math.max(90, props.totalFrames || DEFAULT_SALT_PROPS.totalFrames),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="DioramaQuakeTower"
        component={QuakeTower as React.ComponentType<Partial<QuakeTowerProps> & Record<string, unknown>>}
        durationInFrames={DEFAULT_QUAKE_PROPS.totalFrames}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_QUAKE_PROPS as Partial<QuakeTowerProps> & Record<string, unknown>}
        calculateMetadata={({ props }: { props: Partial<QuakeTowerProps> & Record<string, unknown> }) => ({
          durationInFrames: Math.max(90, props.totalFrames || DEFAULT_QUAKE_PROPS.totalFrames),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="ZamzamBeneath"
        component={ZamzamBeneath as React.ComponentType<Partial<ZamzamBeneathProps> & Record<string, unknown>>}
        durationInFrames={DEFAULT_ZAMZAM_PROPS.totalFrames}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_ZAMZAM_PROPS as Partial<ZamzamBeneathProps> & Record<string, unknown>}
        calculateMetadata={({ props }: { props: Partial<ZamzamBeneathProps> & Record<string, unknown> }) => ({
          durationInFrames: Math.max(90, props.totalFrames || DEFAULT_ZAMZAM_PROPS.totalFrames),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="DioramaHijrIsmail"
        component={HijrIsmail as React.ComponentType<Partial<HijrIsmailProps> & Record<string, unknown>>}
        durationInFrames={DEFAULT_HIJR_PROPS.totalFrames}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_HIJR_PROPS as Partial<HijrIsmailProps> & Record<string, unknown>}
        calculateMetadata={({ props }: { props: Partial<HijrIsmailProps> & Record<string, unknown> }) => ({
          durationInFrames: Math.max(90, props.totalFrames || DEFAULT_HIJR_PROPS.totalFrames),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="FxShowcase"
        component={FxShowcase}
        durationInFrames={FX_SHOWCASE_FRAMES}
        fps={30}
        width={1080}
        height={1920}
      />
      <Composition
        id="DuoTalkShowcase"
        component={DuoTalkShowcase as React.ComponentType<DuoTalkProps & Record<string, unknown>>}
        durationInFrames={DEFAULT_DUO_TALK_PROPS.totalFrames}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_DUO_TALK_PROPS as DuoTalkProps & Record<string, unknown>}
        calculateMetadata={({ props }: { props: DuoTalkProps & Record<string, unknown> }) => ({
          durationInFrames: Math.max(90, props.totalFrames || DEFAULT_DUO_TALK_PROPS.totalFrames),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="PdfStudioGuide"
        component={PdfStudioGuide as React.ComponentType<PdfStudioGuideProps & Record<string, unknown>>}
        durationInFrames={1515}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={{ totalFrames: 1515, fps: 30, scenes: [], cues: [] } as PdfStudioGuideProps & Record<string, unknown>}
        calculateMetadata={({ props }: { props: PdfStudioGuideProps & Record<string, unknown> }) => ({
          durationInFrames: Math.max(90, props.totalFrames || 1515),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="PdfStudioGuide2"
        component={PdfStudioGuide2 as React.ComponentType<PdfStudioGuide2Props & Record<string, unknown>>}
        durationInFrames={3414}
        fps={30}
        width={1920}
        height={1080}
        defaultProps={{ totalFrames: 3414, fps: 30, scenes: [], cues: [] } as PdfStudioGuide2Props & Record<string, unknown>}
        calculateMetadata={({ props }: { props: PdfStudioGuide2Props & Record<string, unknown> }) => ({
          durationInFrames: Math.max(90, props.totalFrames || 3414),
          fps: props.fps || 30,
          width: 1920,
          height: 1080,
        })}
      />
      <Composition
        id="ObsidianGuide"
        component={ObsidianGuide as React.ComponentType<ObsidianGuideProps & Record<string, unknown>>}
        durationInFrames={850}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={{ totalFrames: 850, fps: 30, scenes: [] } as ObsidianGuideProps & Record<string, unknown>}
        calculateMetadata={({ props }: { props: ObsidianGuideProps & Record<string, unknown> }) => ({
          durationInFrames: Math.max(90, props.totalFrames || 850),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="YaolokPopBumper"
        component={YaolokPopBumper}
        durationInFrames={90}
        fps={30}
        width={1080}
        height={1920}
      />
      <Composition
        id="YaolokNewsIdent"
        component={YaolokNewsIdent}
        durationInFrames={105}
        fps={30}
        width={1920}
        height={1080}
      />
      <Composition
        id="YaolokNewsIdentVertical"
        component={YaolokNewsIdent}
        durationInFrames={105}
        fps={30}
        width={1080}
        height={1920}
      />
      <Composition
        id="JaisangobDawnReveal"
        component={JaisangobDawnReveal}
        durationInFrames={120}
        fps={30}
        width={1080}
        height={1920}
      />
      <Composition
        id="JaisangobMinimalGold"
        component={JaisangobMinimalGold}
        durationInFrames={90}
        fps={30}
        width={1920}
        height={1080}
      />
      <Composition
        id="JaisangobMinimalGoldVertical"
        component={JaisangobMinimalGold}
        durationInFrames={90}
        fps={30}
        width={1080}
        height={1920}
      />
      <Composition
        id="BonusYaolokSky"
        component={BonusYaolokSky as React.FC<BonusClipProps & Record<string, unknown>>}
        durationInFrames={980}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={{ totalFrames: 980, fps: 30, scenes: [] } as BonusClipProps & Record<string, unknown>}
        calculateMetadata={({ props }: { props: BonusClipProps & Record<string, unknown> }) => ({
          durationInFrames: Math.max(90, props.totalFrames || 980),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="BonusJaisangobPeace"
        component={BonusJaisangobPeace as React.FC<BonusClipProps & Record<string, unknown>>}
        durationInFrames={980}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={{ totalFrames: 980, fps: 30, scenes: [] } as BonusClipProps & Record<string, unknown>}
        calculateMetadata={({ props }: { props: BonusClipProps & Record<string, unknown> }) => ({
          durationInFrames: Math.max(90, props.totalFrames || 980),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="SilhouetteThornPath"
        component={ThornPath as React.ComponentType<Partial<ThornPathProps> & Record<string, unknown>>}
        durationInFrames={DEFAULT_THORN_PROPS.totalFrames}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_THORN_PROPS as Partial<ThornPathProps> & Record<string, unknown>}
        calculateMetadata={({ props }: { props: Partial<ThornPathProps> & Record<string, unknown> }) => ({
          durationInFrames: Math.max(90, props.totalFrames || DEFAULT_THORN_PROPS.totalFrames),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="SilhouetteManners"
        component={Manners as React.ComponentType<Partial<MannersProps> & Record<string, unknown>>}
        durationInFrames={DEFAULT_MANNERS_PROPS.totalFrames}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_MANNERS_PROPS as Partial<MannersProps> & Record<string, unknown>}
        calculateMetadata={({ props }: { props: Partial<MannersProps> & Record<string, unknown> }) => ({
          durationInFrames: Math.max(90, props.totalFrames || DEFAULT_MANNERS_PROPS.totalFrames),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="ParableEase"
        component={ParableEase as React.ComponentType<Partial<ParableEaseProps> & Record<string, unknown>>}
        durationInFrames={DEFAULT_PARABLE_EASE_PROPS.totalFrames}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_PARABLE_EASE_PROPS as Partial<ParableEaseProps> & Record<string, unknown>}
        calculateMetadata={({ props }: { props: Partial<ParableEaseProps> & Record<string, unknown> }) => ({
          durationInFrames: Math.max(90, props.totalFrames || DEFAULT_PARABLE_EASE_PROPS.totalFrames),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="SilhouettePlant"
        component={SilhouettePlant as React.ComponentType<Partial<SilhouettePlantProps> & Record<string, unknown>>}
        durationInFrames={DEFAULT_PLANT_PROPS.totalFrames}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_PLANT_PROPS as Partial<SilhouettePlantProps> & Record<string, unknown>}
        calculateMetadata={({ props }: { props: Partial<SilhouettePlantProps> & Record<string, unknown> }) => ({
          durationInFrames: Math.max(90, props.totalFrames || DEFAULT_PLANT_PROPS.totalFrames),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="DioramaGiza"
        component={DioramaGiza as React.ComponentType<Partial<GizaProps> & Record<string, unknown>>}
        durationInFrames={DEFAULT_GIZA_PROPS.totalFrames}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_GIZA_PROPS as Partial<GizaProps> & Record<string, unknown>}
        calculateMetadata={({ props }: { props: Partial<GizaProps> & Record<string, unknown> }) => ({
          durationInFrames: Math.max(90, props.totalFrames || DEFAULT_GIZA_PROPS.totalFrames),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="ParablePackets"
        component={ParablePackets as React.ComponentType<Partial<ParablePacketsProps> & Record<string, unknown>>}
        durationInFrames={DEFAULT_PARABLE_PACKETS_PROPS.totalFrames}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_PARABLE_PACKETS_PROPS as Partial<ParablePacketsProps> & Record<string, unknown>}
        calculateMetadata={({ props }: { props: Partial<ParablePacketsProps> & Record<string, unknown> }) => ({
          durationInFrames: Math.max(90, props.totalFrames || DEFAULT_PARABLE_PACKETS_PROPS.totalFrames),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="ParableRest"
        component={ParableRest as React.ComponentType<Partial<ParableRestProps> & Record<string, unknown>>}
        durationInFrames={DEFAULT_PARABLE_REST_PROPS.totalFrames}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_PARABLE_REST_PROPS as Partial<ParableRestProps> & Record<string, unknown>}
        calculateMetadata={({ props }: { props: Partial<ParableRestProps> & Record<string, unknown> }) => ({
          durationInFrames: Math.max(90, props.totalFrames || DEFAULT_PARABLE_REST_PROPS.totalFrames),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="SilhouetteGaitLab"
        component={SilhouetteGaitLab}
        durationInFrames={300}
        fps={30}
        width={1080}
        height={1920}
      />
      <Composition
        id="NoInternetFuture"
        component={NoInternetFuture as React.ComponentType<Partial<NoInternetFutureProps> & Record<string, unknown>>}
        durationInFrames={DEFAULT_NO_INTERNET_PROPS.totalFrames}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_NO_INTERNET_PROPS as Partial<NoInternetFutureProps> & Record<string, unknown>}
        calculateMetadata={({ props }: { props: Partial<NoInternetFutureProps> & Record<string, unknown> }) => ({
          durationInFrames: Math.max(90, props.totalFrames || DEFAULT_NO_INTERNET_PROPS.totalFrames),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="WahidAndroidGuide"
        component={WahidAndroidGuide as React.ComponentType<Partial<WahidAndroidGuideProps> & Record<string, unknown>>}
        durationInFrames={DEFAULT_WAHID_ANDROID_PROPS.totalFrames}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_WAHID_ANDROID_PROPS as Partial<WahidAndroidGuideProps> & Record<string, unknown>}
        calculateMetadata={({ props }: { props: Partial<WahidAndroidGuideProps> & Record<string, unknown> }) => ({
          durationInFrames: Math.max(90, props.totalFrames || DEFAULT_WAHID_ANDROID_PROPS.totalFrames),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="WahidBioOsGuide"
        component={WahidBioOsGuide as React.ComponentType<Partial<WahidBioOsGuideProps> & Record<string, unknown>>}
        durationInFrames={DEFAULT_WAHID_BIOOS_PROPS.totalFrames}
        fps={30}
        width={1920}
        height={1080}
        defaultProps={DEFAULT_WAHID_BIOOS_PROPS as Partial<WahidBioOsGuideProps> & Record<string, unknown>}
        calculateMetadata={({ props }: { props: Partial<WahidBioOsGuideProps> & Record<string, unknown> }) => ({
          durationInFrames: Math.max(90, props.totalFrames || DEFAULT_WAHID_BIOOS_PROPS.totalFrames || 900),
          fps: props.fps || 30,
          width: 1920,
          height: 1080,
        })}
      />
      <Composition
        id="WahidBioOsGuideVertical"
        component={WahidBioOsGuideVertical as React.ComponentType<Partial<WahidBioOsGuideProps> & Record<string, unknown>>}
        durationInFrames={DEFAULT_WAHID_BIOOS_PROPS.totalFrames}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_WAHID_BIOOS_PROPS as Partial<WahidBioOsGuideProps> & Record<string, unknown>}
        calculateMetadata={({ props }: { props: Partial<WahidBioOsGuideProps> & Record<string, unknown> }) => ({
          durationInFrames: Math.max(90, props.totalFrames || DEFAULT_WAHID_BIOOS_PROPS.totalFrames || 900),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="KhaideeFamilyGuide"
        component={KhaideeFamilyGuide as React.ComponentType<Partial<KhaideeFamilyGuideProps> & Record<string, unknown>>}
        durationInFrames={DEFAULT_KHAIDEE_GUIDE_PROPS.totalFrames}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_KHAIDEE_GUIDE_PROPS as Partial<KhaideeFamilyGuideProps> & Record<string, unknown>}
        calculateMetadata={({ props }: { props: Partial<KhaideeFamilyGuideProps> & Record<string, unknown> }) => ({
          durationInFrames: Math.max(90, props.totalFrames || DEFAULT_KHAIDEE_GUIDE_PROPS.totalFrames || 900),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="PersonalMapGuideVertical"
        component={PersonalMapGuideVertical as React.ComponentType<Partial<PersonalMapGuideProps> & Record<string, unknown>>}
        durationInFrames={DEFAULT_PERSONAL_MAP_GUIDE_PROPS.totalFrames}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_PERSONAL_MAP_GUIDE_PROPS as Partial<PersonalMapGuideProps> & Record<string, unknown>}
        calculateMetadata={({ props }: { props: Partial<PersonalMapGuideProps> & Record<string, unknown> }) => ({
          durationInFrames: Math.max(90, props.totalFrames || DEFAULT_PERSONAL_MAP_GUIDE_PROPS.totalFrames || 900),
          fps: props.fps || 30,
          width: 1080,
          height: 1920,
        })}
      />
      <Composition
        id="HandControlGuide"
        component={HandControlGuide as React.ComponentType<Partial<HandControlGuideProps> & Record<string, unknown>>}
        durationInFrames={DEFAULT_HAND_GUIDE_PROPS.totalFrames}
        fps={30}
        width={1920}
        height={1080}
        defaultProps={DEFAULT_HAND_GUIDE_PROPS as Partial<HandControlGuideProps> & Record<string, unknown>}
        calculateMetadata={({ props }: { props: Partial<HandControlGuideProps> & Record<string, unknown> }) => ({
          durationInFrames: Math.max(90, props.totalFrames || DEFAULT_HAND_GUIDE_PROPS.totalFrames || 900),
          fps: props.fps || 30,
          width: 1920,
          height: 1080,
        })}
      />
      <Composition
        id="HandGestureReal"
        component={HandGestureReal as React.ComponentType<Partial<HandGestureRealProps> & Record<string, unknown>>}
        durationInFrames={DEFAULT_HAND_REAL_PROPS.totalFrames}
        fps={30}
        width={1920}
        height={1080}
        defaultProps={DEFAULT_HAND_REAL_PROPS as Partial<HandGestureRealProps> & Record<string, unknown>}
        calculateMetadata={({ props }: { props: Partial<HandGestureRealProps> & Record<string, unknown> }) => ({
          durationInFrames: Math.max(90, props.totalFrames || DEFAULT_HAND_REAL_PROPS.totalFrames || 900),
          fps: props.fps || 30,
          width: 1920,
          height: 1080,
        })}
      />
    </>
  );
};
